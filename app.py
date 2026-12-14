"""Comida para el gato: tickets semanales + cámara en vivo, sin sonido, solo al servir comida.

Variables de entorno:
  PETKIT_USER, PETKIT_PASS, PETKIT_REGION (ej. MX), TZ (ej. America/Mexico_City)
  TICKETS_PER_WEEK=14 (para todos juntos)  FEED_AMOUNT=10  COOLDOWN_HOURS=3  LIVE_MINUTES=3  DATA_DIR=./data
  RELAY_FPS=8  RELAY_BROWSER=chrome (o chromium para probar sin Chrome)
  ALBUM_VIDEOS=40  ALBUM_FOTOS=300  -> cuántos se guardan (se borran los más viejos)
  FAKE_PETKIT=1  -> no toca el comedero real (para probar)
  NO_FOOD=1      -> comedero real, prende la cámara pero no suelta comida (para probar el en vivo)
"""
import asyncio, json, os, re, secrets, sqlite3, time
from datetime import datetime
from pathlib import Path
from urllib.parse import quote
from zoneinfo import ZoneInfo

import aiohttp
from aiohttp import web

TZ = ZoneInfo(os.environ.get("TZ", "America/Mexico_City"))
TICKETS = int(os.environ.get("TICKETS_PER_WEEK", 14))
AMOUNT = int(os.environ.get("FEED_AMOUNT", 10))
COOLDOWN = float(os.environ.get("COOLDOWN_HOURS", 3)) * 3600
LIVE = float(os.environ.get("LIVE_MINUTES", 3)) * 60
DATA = Path(os.environ.get("DATA_DIR", "data"))
FAKE = os.environ.get("FAKE_PETKIT") == "1"
NO_FOOD = os.environ.get("NO_FOOD") == "1"
# App ID de Agora que usa la app de PetKit (sacado de la integración de Home Assistant)
AGORA_APP_ID = "244c49951296440cbc1e3b937bf5e410"

DATA.mkdir(parents=True, exist_ok=True)
ALBUM = DATA / "album"
ALBUM.mkdir(exist_ok=True)
KEEP = {"video": int(os.environ.get("ALBUM_VIDEOS", 40)), "foto": int(os.environ.get("ALBUM_FOTOS", 300))}
db = sqlite3.connect(DATA / "gato.db")
db.execute("create table if not exists feeds(id integer primary key, friend text, ts integer, week text)")
lock = asyncio.Lock()
live = {}  # sesión en vivo actual: until, channel, token, uid, task


def week_of(ts):
    y, w, _ = datetime.fromtimestamp(ts, TZ).isocalendar()  # semana lunes-domingo
    return f"{y}-W{w:02d}"


def used(now):
    return db.execute("select count(*) from feeds where week=?", (week_of(now),)).fetchone()[0]


def can_feed(now):
    """Devuelve None si se puede servir, o el motivo por el que no."""
    if used(now) >= TICKETS:
        return "No quedan boletos esta semana. Se renuevan el lunes."
    last = db.execute("select max(ts) from feeds").fetchone()[0]
    if last and now - last < COOLDOWN:  # protege al gato de que le den seguido
        mins = int((COOLDOWN - (now - last)) / 60) + 1
        wait = f"{mins // 60} h {mins % 60:02d} min" if mins >= 60 else f"{mins} min"
        return f"Próximo show en {wait}."
    return None


# ---------- PetKit ----------
class PetKit:
    async def start(self):
        if FAKE:
            return
        from pypetkitapi import PetKitClient, Feeder, FEEDER_WITH_CAMERA
        self.c = PetKitClient(os.environ["PETKIT_USER"], os.environ["PETKIT_PASS"],
                              os.environ.get("PETKIT_REGION", "MX"), str(TZ), session=aiohttp.ClientSession())
        await self.c.get_devices_data()
        self.feeder = next(d for d in self.c.petkit_entities.values()
                           if isinstance(d, Feeder) and d.device_nfo.device_type in FEEDER_WITH_CAMERA)
        print(f"Comedero: {self.feeder.name} ({self.feeder.device_nfo.device_type})", flush=True)

    async def feed(self):
        if FAKE or NO_FOOD:
            return
        from pypetkitapi import FeederCommand
        from pypetkitapi.const import DUAL_HOPPER_DEVICES
        key = "amount1" if self.feeder.device_nfo.device_type in DUAL_HOPPER_DEVICES else "amount"
        if not await self.c.send_api_request(self.feeder.id, FeederCommand.MANUAL_FEED, {key: AMOUNT}):
            raise RuntimeError("PetKit rechazó la orden")

    async def stream(self, seconds):
        """Enciende el en vivo. Devuelve credenciales RTC para el Chrome interno + la tarea que lo mantiene vivo."""
        if FAKE:
            return {"channel": "fake", "token": "fake", "uid": 1, "task": asyncio.create_task(asyncio.sleep(seconds))}
        lf = await self.c.get_live_feed(self.feeder.id)
        rtm = Signal(lf.app_rtm_user_id, lf.dev_rtm_user_id, lf.rtm_token)
        if not await rtm.send("start_live", {"isSD": 0}, ack=True, tries=5):
            raise RuntimeError("La cámara no respondió a start_live")
        return {"channel": lf.channel_id, "token": lf.rtc_token, "uid": lf.uid,
                "task": asyncio.create_task(rtm.keep(seconds))}


class Signal:
    """Mensajes a la cámara por Agora RTM REST: start_live, latido cada 0.5 s, stop_live."""
    def __init__(self, me, dev, token):
        self.me, self.dev, self.token = me, dev, token

    async def send(self, cmd, payload=None, ack=False, tries=1):
        body = {"destination": self.dev, "enable_offline_messaging": False, "enable_historical_messaging": False,
                "payload": json.dumps({"cmd": cmd, **({"payload": payload} if payload else {})}, separators=(",", ":"))}
        headers = {"x-agora-token": self.token, "x-agora-uid": self.me, "Authorization": f"agora token={self.token}"}
        url = (f"https://api.agora.io/dev/v2/project/{AGORA_APP_ID}/rtm/users/{quote(self.me, safe='')}/peer_messages"
               + ("?wait_for_ack=true" if ack else ""))
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as s:
            for i in range(tries):
                try:
                    async with s.post(url, json=body, headers=headers) as r:
                        d = await r.json(content_type=None) if r.status == 200 else {}
                    if d.get("result") == "success" and d.get("code") in ("message_sent", "message_delivered"):
                        return True
                except (aiohttp.ClientError, TimeoutError, ValueError):
                    pass
                if i < tries - 1:
                    await asyncio.sleep(1)
        return False

    async def keep(self, seconds):
        end = time.time() + seconds
        try:
            while time.time() < end:  # sin latido la cámara corta la transmisión
                await asyncio.sleep(0.5)
                await self.send("live_heartbeat", {"isSD": 0})
        finally:
            await self.send("stop_live")


petkit = PetKit()


# ---------- Relay: un Chrome sin ventana ve la cámara una vez y reparte imágenes a todos ----------
SECRET = secrets.token_urlsafe(24)  # para que solo nuestro Chrome interno pueda mandar imágenes
PORT = int(os.environ.get("PORT", 8080))
FPS = int(os.environ.get("RELAY_FPS", 8))
frame = {"jpg": None, "ev": asyncio.Event()}


def publish(jpg):
    frame["jpg"] = jpg
    ev, frame["ev"] = frame["ev"], asyncio.Event()
    ev.set()  # despierta a todos los que están viendo


async def run_relay(seconds):
    from playwright.async_api import async_playwright
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(channel=os.environ.get("RELAY_BROWSER", "chrome"),
                                        args=["--autoplay-policy=no-user-gesture-required"])
            page = await b.new_page()
            page.on("console", lambda m: m.type == "error" and print("relay:", m.text, flush=True))
            await page.goto(f"http://127.0.0.1:{PORT}/relay?k={SECRET}")
            await asyncio.sleep(seconds)
            await b.close()
    except Exception as e:
        print("relay:", repr(e), flush=True)


RELAY_PAGE = """<!doctype html><meta charset=utf-8><div id=cam></div><canvas id=c></canvas>
<script src="/agora.js"></script><script>
const s = %s, FPS = %d, ws = new WebSocket(`ws://${location.host}/ingest?k=${s.k}`);
const cv = document.getElementById("c"), ctx = cv.getContext("2d");
let video = null;
setInterval(() => {   // %d imágenes por segundo, máximo 960 px de ancho
  if (ws.readyState !== 1 || ws.bufferedAmount > 1e6) return;
  if (s.fake) { cv.width = 640; cv.height = 360; ctx.fillStyle = `hsl(${Date.now() / 20 %% 360},60%%,50%%)`;
    ctx.fillRect(0, 0, 640, 360); ctx.fillStyle = "#fff"; ctx.font = "40px sans-serif";
    ctx.fillText("PRUEBA " + new Date().toLocaleTimeString(), 40, 190); }
  else if (video && video.videoWidth) { const w = Math.min(960, video.videoWidth);
    cv.width = w; cv.height = Math.round(video.videoHeight * w / video.videoWidth); ctx.drawImage(video, 0, 0, cv.width, cv.height); }
  else return;
  cv.toBlob(b => b && ws.send(b), "image/jpeg", 0.7);
  if (!rec) record();
}, 1000 / FPS);
let rec = null, sent = Promise.resolve();
function record() {   // graba lo mismo que ven todos y lo sube en pedazos al álbum
  const mp4 = MediaRecorder.isTypeSupported("video/mp4;codecs=avc1");
  rec = new MediaRecorder(cv.captureStream(FPS), {mimeType: mp4 ? "video/mp4;codecs=avc1" : "video/webm", videoBitsPerSecond: 1e6});
  rec.ondataavailable = e => { if (e.data.size) sent = sent.then(() =>
    fetch(`/clip?k=${s.k}&ext=${mp4 ? "mp4" : "webm"}`, {method: "POST", body: e.data})); };
  rec.start(2000);
  setTimeout(() => rec.stop(), s.ms - 4000);   // cierra el archivo antes de que se apague el Chrome
}
if (!s.fake) (async () => {
  AgoraRTC.setLogLevel(3);
  const c = AgoraRTC.createClient({mode: "live", codec: "h264"});
  await c.setClientRole("audience");
  c.on("user-published", async (user, kind) => {
    if (kind !== "video") return;                // nunca el audio: sin sonido
    await c.subscribe(user, "video");
    user.videoTrack.play(document.getElementById("cam"));
    video = document.querySelector("#cam video");
  });
  await c.join(s.app_id, s.channel, s.token, s.uid);
})().catch(e => console.error(String(e)));
</script>"""


async def relay_page(req):
    s = current_live()
    if req.query.get("k") != SECRET or not s:
        raise web.HTTPForbidden()
    cfg = {"k": SECRET, "fake": FAKE, "app_id": AGORA_APP_ID, "channel": s["channel"], "token": s["token"], "uid": s["uid"],
           "ms": int((s["until"] - time.time()) * 1000)}
    return web.Response(text=RELAY_PAGE % (json.dumps(cfg), FPS, FPS), content_type="text/html")


async def ingest(req):
    if req.query.get("k") != SECRET:
        raise web.HTTPForbidden()
    ws = web.WebSocketResponse(max_msg_size=4 * 1024 * 1024)
    await ws.prepare(req)
    async for msg in ws:
        if msg.type == web.WSMsgType.BINARY:
            publish(msg.data)
    return ws


def prune(kind, ext):
    files = sorted(f for e in ext for f in ALBUM.glob("*." + e))
    for f in files[:-KEEP[kind]]:
        f.unlink()


async def clip(req):
    """Pedazos del video del en vivo, en orden; se pegan en un solo archivo."""
    ext = req.query.get("ext")
    if req.query.get("k") != SECRET or ext not in ("mp4", "webm") or not live:
        raise web.HTTPForbidden()
    with open(ALBUM / f"{live['id']}.{ext}", "ab") as f:
        f.write(await req.read())
    prune("video", ("mp4", "webm"))
    return web.Response(text="ok")


last_foto = [0.0]


async def foto(req):
    now = time.time()
    if not current_live() or not frame["jpg"]:
        return web.json_response({"msg": "Solo se puede tomar foto durante el en vivo."}, status=409)
    if now - last_foto[0] < 3:  # nadie llena el álbum apretando muchas veces
        return web.json_response({"msg": "Espera unos segundos para otra foto."}, status=429)
    last_foto[0] = now
    (ALBUM / f"{int(now * 1000)}.jpg").write_bytes(frame["jpg"])
    prune("foto", ("jpg",))
    return web.json_response({"msg": "Foto guardada."})


async def mjpeg(req):
    """Video sin sonido para cualquier cantidad de personas: una imagen JPEG tras otra."""
    if not current_live():
        raise web.HTTPNotFound()
    resp = web.StreamResponse(headers={"Content-Type": "multipart/x-mixed-replace; boundary=frame",
                                       "Cache-Control": "no-store"})
    await resp.prepare(req)
    try:
        while current_live():
            ev = frame["ev"]
            try:
                await asyncio.wait_for(ev.wait(), 5)
            except TimeoutError:
                continue
            jpg = frame["jpg"]
            await resp.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(jpg) + jpg + b"\r\n")
    except (ConnectionResetError, asyncio.CancelledError):
        pass
    return resp


# ---------- API para la página (React, en web/) ----------
def current_live():
    return live if live and time.time() < live["until"] else None


PHOTO = Path(__file__).with_name("dijkstra.jpg")  # pon aquí una foto de Dijkstra dormido; si no hay, se usa un dibujo
WEB = Path(__file__).with_name("web") / "dist"   # la página ya construida con `npm run build`
DIAS = "lun mar mié jue vie sáb dom".split()


def skyline(w=1200, h=220):
    """Nueva York de noche, dibujada una vez al arrancar: dos capas de edificios, el Empire State,
    el Chrysler y el One World Trade Center, tanques de agua, ventanas que se prenden y apagan,
    estrellas y la luz roja de la antena."""
    import random
    rnd, back, front, wins, stars = random.Random(1975), [], [], [], []
    x = -10
    while x < w:  # capa de atrás, más alta y azulada
        bw, bh = rnd.randint(40, 90), rnd.randint(90, 170)
        back.append(f'<rect x="{x}" y="{h - bh}" width="{bw}" height="{bh}"/>')
        x += bw + rnd.randint(-6, 4)
    # edificios famosos, en lugares fijos para que en celular se vean a los lados del letrero
    famous = [(296, 378), (806, 856), (930, 998)]
    def lights(x0, x1, y0, step=9):
        for wy in range(y0, h - 10, 11):
            for wx in range(x0, x1 - 3, step):
                r = rnd.random()
                if r < .22:
                    cls = ' class=tw style="animation-delay:-%.1fs;animation-duration:%ds"' % (rnd.uniform(0, 20), rnd.randint(9, 22)) if r < .07 else ""
                    wins.append(f'<rect x="{wx}" y="{wy}" width="4" height="6"{cls}/>')
    x = -10
    while x < w:  # capa de enfrente: edificios comunes con ventanas, tanques de agua y cornisas
        if hit := next((f for f in famous if f[0] - 4 <= x < f[1]), None):
            x = hit[1] + 2
            continue
        nxt = min([f[0] for f in famous if f[0] > x] + [w + 10])
        bw, bh = min(rnd.randint(36, 84), max(20, nxt - x - 2)), rnd.randint(45, 115)
        top = h - bh
        front.append(f'<rect x="{x}" y="{top}" width="{bw}" height="{bh}"/>')
        if rnd.random() < .4 and bw > 30:  # tanque de agua de madera sobre patas
            tx = x + rnd.randint(6, bw - 24)
            front.append(f'<path d="M{tx} {top}l3-8h14l3 8M{tx + 3} {top - 8}v-14h14v14M{tx + 2} {top - 22}l8-7 8 7z" '
                         f'fill="none" stroke="#1b1410" stroke-width="2.5"/><rect x="{tx + 3}" y="{top - 22}" width="14" height="14"/>')
        elif rnd.random() < .5:
            front.append(f'<rect x="{x - 2}" y="{top - 3}" width="{bw + 4}" height="4"/>')  # cornisa
        lights(x + 6, x + bw - 4, top + 8)
        x += bw + rnd.randint(0, 6)
    # Empire State: base ancha, retranqueos, torre, mástil y antena con luz roja
    front.append('<path d="M296 220V128h8v-10h64v10h10v92zM312 118V96h48v22zM322 96V58h28v38zM328 58V40h16v18zM332 40V24h8v16zM335 24V4h2v20z"/>')
    lights(302, 374, 134); lights(316, 358, 102); lights(326, 348, 64, 7)
    beacon = (336, 4)
    # Chrysler: torre delgada con corona de arcos escalonados y aguja
    front.append('<path d="M806 220V92h50v128zM810 92q21-30 42 0zM814 80q17-26 34 0zM818 68q13-22 26 0zM822 56q9-18 18 0zM829 44l2-40 2 40z"/>')
    wins.extend(f'<path d="M{cx - 2} {cy}l2-5 2 5z"/>' for cx, cy in ((822, 86), (831, 84), (840, 86), (826, 74), (836, 74), (831, 62)))
    lights(812, 852, 100, 8)
    # One World Trade Center: base cuadrada que se afila hacia arriba, con aguja
    front.append('<path d="M930 220V112l18-74h32l18 74v108zM963 38V2h2v36z"/>')
    lights(938, 992, 118, 8)
    for _ in range(45):
        stars.append('<circle cx="%d" cy="%d" r="%.1f" style="animation-delay:-%.1fs"/>'
                     % (rnd.randint(0, w), rnd.randint(4, 90), rnd.uniform(.6, 1.5), rnd.uniform(0, 4)))
    return (f'<svg class=sky viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMax slice" aria-hidden=true>'
            f'<g class=stars>{"".join(stars)}</g><g class=back>{"".join(back)}</g><g class=front>{"".join(front)}</g>'
            f'<g class=wins>{"".join(wins)}</g><circle class=beacon cx="{beacon[0]}" cy="{beacon[1]}" r="3"/></svg>')


SKY_CSS = """<style>.back{fill:#2b2a45}.front{fill:#1b1410}.wins{fill:#ffd77a;opacity:.8}.stars{fill:#fbf3e2}
.stars circle{animation:twinkle 4s ease-in-out infinite alternate}.tw{animation:flick 14s steps(1) infinite}
.beacon{fill:#ff4a3d;animation:blink 2.4s ease-in-out infinite}
@keyframes twinkle{from{opacity:.9}to{opacity:.2}}@keyframes flick{0%{opacity:1}50%{opacity:0}}
@keyframes blink{0%,60%,100%{opacity:.15}70%,85%{opacity:1}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>"""
# como archivo de imagen el SVG tiene que ser XML válido: todos los atributos entre comillas
SKY = re.sub(r'(\s[\w-]+)=([^\s"\'>]+)', r'\1="\2"', skyline()).replace(
    'aria-hidden="true">', 'xmlns="http://www.w3.org/2000/svg">' + SKY_CSS, 1)


def show_time(ts):
    d = datetime.fromtimestamp(ts, TZ)
    return f"{DIAS[d.weekday()]} {d.day}/{d.month} · {d:%H:%M}"


def album_items():
    items = []
    for f in ALBUM.iterdir():
        ts = int(f.stem) / (1000 if f.suffix == ".jpg" else 1)
        items.append({"src": f"album/{f.name}", "kind": "foto" if f.suffix == ".jpg" else "show", "ts": ts, "when": show_time(ts)})
    return sorted(items, key=lambda i: i["ts"], reverse=True)


def state(now):
    """Todo lo que la página necesita saber, en un solo JSON."""
    s, n = current_live(), used(now)
    last = db.execute("select max(ts) from feeds").fetchone()[0]
    return {"left": TICKETS - n, "total": TICKETS, "photo": PHOTO.exists(), "album": album_items(),
            "live": {"ends": s["until"] * 1000} if s else None,
            "soldOut": n >= TICKETS,
            "next": (last + COOLDOWN) * 1000 if last and now - last < COOLDOWN else None}


async def api_state(req):
    return web.json_response(state(time.time()), headers={"Cache-Control": "no-store"})


async def api_feed(req):
    async with lock:  # evita doble clic / dos personas al mismo tiempo
        now = time.time()
        if reason := can_feed(now):
            return web.json_response({"msg": reason, "state": state(now)}, status=409)
        try:
            await petkit.feed()
        except Exception as e:
            print("feed:", repr(e))
            return web.json_response({"msg": "No pudimos hablar con el comedero. No se gastó ningún boleto.",
                                      "state": state(now)}, status=502)
        db.execute("insert into feeds(friend, ts, week) values(?,?,?)", ("publico", int(now), week_of(now)))
        db.commit()
        msg = "Listo, ya cayó la comida."
        try:
            s = await petkit.stream(LIVE)
            live.clear()
            live.update(s, until=now + LIVE, id=int(now))
            live["relay"] = asyncio.create_task(run_relay(LIVE))
        except Exception as e:  # la comida ya salió; solo falló el video
            print("live:", repr(e))
            msg = "La comida ya cayó, pero la cámara no se prendió."
    return web.json_response({"msg": msg, "state": state(now)})


async def skyline_svg(req):
    return web.Response(text=SKY, content_type="image/svg+xml", headers={"Cache-Control": "no-cache"})


async def photo(req):
    if not PHOTO.exists():
        raise web.HTTPNotFound()
    return web.FileResponse(PHOTO)


async def index(req):
    return web.FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})


async def on_start(app):
    await petkit.start()


async def agora_js(req):  # copia fija del SDK oficial de Agora (su CDN no permite verificar integridad)
    return web.FileResponse(Path(__file__).with_name("AgoraRTC_N-4.24.0.js"))


app = web.Application()
app.on_startup.append(on_start)
app.add_routes([
    web.get("/", index),
    web.get("/api/state", api_state),
    web.post("/api/feed", api_feed),
    web.post("/foto", foto),
    web.get("/stream.mjpg", mjpeg),
    web.get("/skyline.svg", skyline_svg),
    web.get("/dijkstra.jpg", photo),
    web.get("/relay", relay_page),
    web.get("/ingest", ingest),
    web.get("/agora.js", agora_js),
    web.post("/clip", clip),
    web.static("/album", ALBUM),
])
if (WEB / "assets").exists():
    app.router.add_static("/assets", WEB / "assets")

if __name__ == "__main__":
    web.run_app(app, port=PORT)
