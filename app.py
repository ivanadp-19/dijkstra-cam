"""Comida para el gato: tickets semanales + cámara en vivo, sin sonido, solo al servir comida.

Variables de entorno:
  PETKIT_USER, PETKIT_PASS, PETKIT_REGION (ej. MX), TZ (ej. America/Mexico_City)
  TICKETS_PER_WEEK=14 (para todos juntos)  FEED_AMOUNT=10  COOLDOWN_HOURS=3  LIVE_MINUTES=3  DATA_DIR=./data
  RELAY_FPS=8  RELAY_BROWSER=chrome (o chromium para probar sin Chrome)
  ALBUM_VIDEOS=40  ALBUM_FOTOS=300  -> cuántos se guardan (se borran los más viejos)
  FAKE_PETKIT=1  -> no toca el comedero real (para probar)
  NO_FOOD=1      -> comedero real, prende la cámara pero no suelta comida (para probar el en vivo)
"""
import asyncio, html, json, os, secrets, sqlite3, time, zlib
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


# ---------- Web: "Noche en la ciudad", un talk show retro en vivo desde NYC ----------
def current_live():
    return live if live and time.time() < live["until"] else None


PHOTO = Path(__file__).with_name("dijkstra.jpg")  # pon aquí una foto de Dijkstra dormido; si no hay, se usa un dibujo
DIAS = "lun mar mié jue vie sáb dom".split()
MSGS = {"ok": "Listo, ya cayó la comida.",
        "nocam": "La comida ya cayó, pero la cámara no se prendió.",
        "err": "No pudimos hablar con el comedero. No se gastó ningún boleto."}
FONT = ('<link rel=preconnect href=https://fonts.googleapis.com><link rel=preconnect href=https://fonts.gstatic.com crossorigin>'
        '<link rel=stylesheet href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@1,9..144,700;1,9..144,900&display=swap">')
ICON = '<svg viewBox="0 0 24 24" aria-hidden=true fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round>%s</svg>'
BELL = ICON % '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/>'
CAMERA = ICON % '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'
def river(w, h, rnd, top=190):
    """El río East: agua con reflejos de luz que se mueven despacio."""
    glints = "".join('<rect x="%d" y="%d" width="%d" height="1.6" rx=".8" style="animation-delay:-%.1fs"/>'
                     % (rnd.randint(0, w), rnd.randint(top + 4, h - 3), rnd.randint(6, 26), rnd.uniform(0, 6)) for _ in range(70))
    return f'<rect class=river x="0" y="{top}" width="{w}" height="{h - top}"/><g class=glints>{glints}</g>'


def brooklyn_bridge():
    """Una torre del puente de Brooklyn en primer plano, a la derecha, con los cables abriéndose hacia la ciudad."""
    tx, tw, top, deck = 112, 58, 30, 168
    def curve(x0, y0, cx, cy, x1, y1, n=30):
        return [((1 - t) ** 2 * x0 + 2 * t * (1 - t) * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * cy + t * t * y1)
                for t in (i / n for i in range(n + 1))]
    main = curve(tx + 4, top + 8, 50, 150, -10, 150)
    cables = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in main) + f"M{tx + tw - 4} {top + 8}Q190 60 210 96"
    hangers = "".join(f"M{x:.1f} {y:.1f}V{deck}" for x, y in main[2:] if deck - y > 3)
    stays = "".join(f"M{tx + 4} {top + 12}L{tx - k * 22} {deck}" for k in range(1, 6))
    tower = (f"M{tx} 220V{top}h{tw}V220z"  # piedra
             f"M{tx + 8} {deck + 2}V{top + 52}q8-22 16 0V{deck + 2}zM{tx + tw - 24} {deck + 2}V{top + 52}q8-22 16 0V{deck + 2}z")  # arcos góticos
    return ('<svg class=bridge viewBox="0 0 200 220" preserveAspectRatio="xMaxYMax meet" aria-hidden=true>'
            f'<path class=stays d="{stays}"/><path class=hangers d="{hangers}"/>'
            f'<rect class=deck x="-10" y="{deck}" width="220" height="7"/>'
            f'<path class=tower fill-rule=evenodd d="{tower}"/><rect class=tower x="{tx - 4}" y="{top - 7}" width="{tw + 8}" height="8"/>'
            f'<path class=lines d="M{tx + 6} {top + 6}h{tw - 12}M{tx + 6} 196h{tw - 12}"/>'
            f'<path class=cables d="{cables}"/></svg>')


BRIDGE = brooklyn_bridge()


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
    water = river(w, h, rnd)
    for _ in range(45):
        stars.append('<circle cx="%d" cy="%d" r="%.1f" style="animation-delay:-%.1fs"/>'
                     % (rnd.randint(0, w), rnd.randint(4, 90), rnd.uniform(.6, 1.5), rnd.uniform(0, 4)))
    return (f'<svg class=sky viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMax slice" aria-hidden=true>'
            f'<g class=stars>{"".join(stars)}</g><g class=back>{"".join(back)}</g><g class=front>{"".join(front)}</g>'
            f'<g class=wins>{"".join(wins)}</g>{water}<circle class=beacon cx="{beacon[0]}" cy="{beacon[1]}" r="3"/></svg>')


SKY = skyline()
SLEEPING = (  # Dijkstra dibujado: gordo, hecho bolita, dormido; respira despacio
    '<svg class=cat viewBox="0 0 200 120" role=img aria-label="Dibujo de Dijkstra dormido">'
    '<g fill=none stroke=#e9a23b stroke-width=2.5 stroke-linecap=round stroke-linejoin=round>'
    '<g class=breathe><path d="M44 104C30 74 62 44 112 44C162 44 190 72 180 104Z" fill=#33271e />'
    '<path d="M124 52q5 8 0 15M140 51q5 9 0 17M156 55q5 8 0 14" stroke-width=2 />'
    '<path d="M178 102c18 2 14 14-22 12c-18-1-30-4-34-8" fill=#33271e /></g>'
    '<path d="M30 100C22 80 28 60 50 55L48 35L66 49C72 47 82 47 88 49L106 35L104 56C122 62 124 84 114 100Z" fill=#33271e />'
    '<path d="M53 44l4 8M101 44l-4 8" stroke-width=2 />'
    '<path d="M50 77q7 6 14 0M80 77q7 6 14 0" />'
    '<path d="M68 85h8l-4 4zM72 89q-4 5-9 2M72 89q4 5 9 2" stroke-width=2 />'
    '<path d="M44 86H24M44 91l-17 5M100 86h20M100 91l17 5" stroke=#d8c6a6 stroke-width=1.5 />'
    '<path d="M52 104q7-8 14 0M78 104q7-8 14 0" fill=#33271e />'
    '</g></svg>')
CHYRON = '<div class=chyron><b>Dijkstra</b></div>'

CSS = """:root{--night:#1b1410;--sky:#20263f;--cream:#fbf3e2;--orange:#b8441f;--mustard:#e9a23b;--muted:#d8c6a6;--line:#5a4636;--bulb:#ffd77a;color-scheme:dark}
*{box-sizing:border-box}html{background:var(--night);color:var(--cream);font:16px/1.5 system-ui,-apple-system,sans-serif}body{margin:0}
::selection{background:var(--mustard);color:var(--night)}:focus-visible{outline:3px solid var(--mustard);outline-offset:3px}
a{color:var(--mustard);text-underline-offset:.2em}
.top{background:linear-gradient(#141a33,var(--sky) 45%,#3a2a3a 80%,var(--night));text-align:center;padding:2.25rem 1rem 0}
.sign{display:inline-block;margin:0;padding:.65rem;border-radius:1rem;text-decoration:none;background:var(--orange) radial-gradient(circle,var(--bulb) 2.6px,transparent 3.2px) 0 0/14px 14px}
.sign.on{animation:chase .9s steps(1) infinite}@keyframes chase{50%{background-position:7px 7px}}
.name{display:block;background:var(--cream);color:var(--orange);border-radius:.45rem;padding:.25rem 1.3rem .4rem;font:italic 900 clamp(2.6rem,12vw,3.8rem)/1.05 Fraunces,Georgia,serif;letter-spacing:-.01em}
.sign small{display:block;width:max-content;margin:.45rem auto 0;padding:.25rem .5rem;border-radius:.25rem;background:var(--orange);font:800 .8rem/1 system-ui,sans-serif;letter-spacing:.3em;text-transform:uppercase;color:var(--cream)}
.top{position:relative}.top .sign{position:relative;z-index:1}
.sky{display:block;width:100%;height:clamp(130px,22vw,220px);margin-top:-3.5rem}
.sky .back{fill:#2b2a45}.sky .front{fill:var(--night)}.sky .wins{fill:var(--bulb);opacity:.8}
.sky .stars{fill:#fbf3e2}
.top>.bridge{position:absolute;right:0;bottom:0;height:clamp(150px,24vw,250px);width:auto;aspect-ratio:200/220}
.bridge .stays,.bridge .hangers{fill:none;stroke:#d8c6a6;stroke-width:.8;opacity:.5}.bridge .deck{fill:#2e2520}
.bridge .tower{fill:#5e4a3c}.bridge .lines{fill:none;stroke:#7a6250;stroke-width:1.5}
.bridge .cables{fill:none;stroke:var(--bulb);stroke-width:2.2;opacity:.9}.sky .stars circle{animation:twinkle 4s ease-in-out infinite alternate}
.sky .tw{animation:flick 14s steps(1) infinite}.beacon{fill:#ff4a3d;animation:blink 2.4s ease-in-out infinite}
@keyframes twinkle{from{opacity:.9}to{opacity:.2}}@keyframes flick{0%{opacity:1}50%{opacity:0}}
@keyframes blink{0%,60%,100%{opacity:.15}70%,85%{opacity:1}}
main{max-width:34rem;margin:0 auto;padding:0 1rem 3rem}
h2{font:italic 900 2rem/1.1 Fraunces,Georgia,serif;margin:3rem 0 0;text-wrap:balance}
.stage{position:relative;aspect-ratio:16/10;background:#2a211b;border:3px solid var(--mustard);border-radius:.5rem;overflow:hidden}
.stage img,.stage .cat{display:block;width:100%;height:100%;object-fit:contain}
.stage .cat{padding:1.25rem 1rem 3.75rem 5rem}
.cat .breathe{transform-box:fill-box;transform-origin:50% 100%;animation:breathe 4.5s ease-in-out infinite alternate}
@keyframes breathe{to{transform:scale(1.03,1.06)}}
.tag{position:absolute;top:.65rem;left:.65rem;font:800 .75rem/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;padding:.4rem .6rem;border-radius:.25rem}
.tag.on{background:var(--orange);color:#fff}.tag.off{background:#0e0b09d9;color:var(--muted)}
.chyron{position:absolute;left:0;bottom:.85rem;max-width:88%;background:var(--cream);color:#4a2e1a;padding:.4rem .9rem .5rem;border-radius:0 .3rem .3rem 0;box-shadow:0 6px 16px #0007;font-size:.8rem;line-height:1.3}
.chyron b{display:block;font:italic 900 1.2rem/1.1 Fraunces,Georgia,serif;color:var(--orange)}
.trouble{position:absolute;inset:0;display:grid;place-items:center;padding:1.5rem;text-align:center;
 background:linear-gradient(90deg,#fbf3e2 0 14%,#e9a23b 0 28%,#7fb8a4 0 42%,#6c8f3c 0 56%,#b8441f 0 70%,#8c2f39 0 84%,#2f3f7a 0)}
.trouble[hidden]{display:none}.trouble p{margin:0;background:var(--night);padding:.8rem 1.1rem;border-radius:.3rem;font-weight:600}
.msg{margin:1.25rem 0 0;padding:.75rem 1rem;border:1px solid var(--line);border-radius:.4rem;background:#2a211b}
.info{margin:1.25rem 0 .75rem;color:var(--muted)}.info b{color:var(--cream);font-variant-numeric:tabular-nums}
.wait{margin:.25rem 0 0;font:italic 700 1.3rem/1.35 Fraunces,Georgia,serif;text-wrap:balance}
.btn{display:flex;align-items:center;justify-content:center;gap:.6rem;width:100%;min-height:3.5rem;padding:.5rem 1rem;border:0;border-radius:.45rem;
 background:var(--mustard);color:var(--night);font:800 1.05rem/1 system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;text-decoration:none;cursor:pointer;
 box-shadow:0 6px 18px #0006;transition:background .2s cubic-bezier(.16,1,.3,1),transform .2s cubic-bezier(.16,1,.3,1)}
.btn:hover{background:#f2b453}.btn:active{transform:translateY(2px)}.btn svg{width:1.4em;height:1.4em;flex:none}
.btn.ghost{background:transparent;color:var(--cream);border:2px solid var(--line);box-shadow:none}.btn.ghost:hover{border-color:var(--mustard)}
.row{display:flex;gap:.9rem;align-items:center;margin-top:1rem}.row .btn{flex:1}
.clock{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.status{min-height:1.5em;margin:.6rem 0 0;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));gap:1.75rem 1.5rem;margin-top:1.5rem;padding:0 .5rem}
.shot{margin:0;background:var(--cream);padding:.75rem .75rem 0;border-radius:2px;box-shadow:0 10px 24px #0008;transform:rotate(-2deg);transition:transform .3s cubic-bezier(.16,1,.3,1)}
.shot:nth-child(2n){transform:rotate(1.5deg)}.shot:nth-child(3n){transform:rotate(-1deg)}.shot:nth-child(5n){transform:rotate(2.5deg)}
.shot:hover,.shot:focus-within{transform:none}
.shot img,.shot video{display:block;width:100%;aspect-ratio:1;object-fit:cover;background:#2a211b}
.shot figcaption{display:flex;justify-content:space-between;align-items:baseline;gap:.5rem;padding:1rem .15rem 1.4rem;color:#4a2e1a;font-size:.85rem}
.shot figcaption b{font:italic 900 1rem/1.2 Fraunces,Georgia,serif;color:var(--orange)}
.empty{color:var(--muted);margin-top:1rem}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.sign.on,.sky *,.cat .breathe{animation:none}.btn,.shot{transition:none}}"""


CSS_V = zlib.crc32(CSS.encode())  # cambia cuando cambia el CSS, para que nadie se quede con el viejo


def shell(title, body, on=False):
    sign = f'<h1 class="sign{" on" if on else ""}"><span class=name>Dijkstra</span><small>En vivo desde NYC</small></h1>'
    return web.Response(text=f"""<!doctype html><html lang=es><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><meta name=theme-color content="#20263f">
<title>{title}</title>{FONT}<link rel=stylesheet href="style.css?v={CSS_V}">
<header class=top>{sign}{SKY}{BRIDGE}</header>
<main>{body}</main></html>""", content_type="text/html")


async def style(req):
    return web.Response(text=CSS, content_type="text/css", headers={"Cache-Control": "max-age=31536000, immutable"})


async def photo(req):
    if not PHOTO.exists():
        raise web.HTTPNotFound()
    return web.FileResponse(PHOTO)


async def page(req):
    now = time.time()
    left = TICKETS - used(now)
    msg = MSGS.get(req.query.get("m"))
    top = f"<p class=msg role=status>{msg}</p>" if msg else ""
    if s := current_live():
        stage = f"""<div class=stage><img id=feed src="stream.mjpg" alt="Dijkstra en vivo, sin sonido">
<span class="tag on">En vivo</span>{CHYRON}
<div class=trouble id=trouble hidden><p>Sin señal de la cámara.</p></div></div>
<div class=row><button class="btn ghost" id=snap type=button>{CAMERA}Tomar foto</button><span class=clock id=clock></span></div>
<p class=status id=snapmsg role=status></p>"""
        script = f"""<script>const end = Date.now() + {int(s["until"] - now)} * 1000;
const tick = () => {{ const n = Math.max(0, Math.round((end - Date.now()) / 1000));
  clock.textContent = `Termina en ${{Math.floor(n / 60)}}:${{String(n % 60).padStart(2, "0")}}`;
  if (!n) location.href = "./"; }};
tick(); setInterval(tick, 1000);
const bad = () => {{ if (!document.hidden) trouble.hidden = false; }};
feed.onerror = bad;
setTimeout(() => {{ if (!feed.naturalWidth) bad(); }}, 20000);
document.addEventListener("visibilitychange", () => {{   // no gastar internet con la pestaña escondida
  if (document.hidden) feed.src = ""; else {{ trouble.hidden = true; feed.src = "stream.mjpg?" + Date.now(); }} }});
snap.onclick = async () => {{
  try {{ snapmsg.textContent = (await (await fetch("foto", {{method: "post"}})).json()).msg; }}
  catch {{ snapmsg.textContent = "No se pudo tomar la foto. Intenta otra vez."; }} }};</script>"""
        controls = ""
    else:
        pic = '<img src="dijkstra.jpg" alt="Dijkstra dormido">' if PHOTO.exists() else SLEEPING
        stage = f'<div class=stage>{pic}<span class="tag off">Fuera del aire</span>{CHYRON}</div>'
        if blocked := can_feed(now):
            controls = f"<p class=wait>{html.escape(blocked)}</p>"
        else:
            controls = f"<form method=post action=feed><button class=btn>{BELL}Tocar la campana</button></form>"
        script = """<script>setInterval(async () => {   // si alguien toca la campana, todos pasan al en vivo
  try { if ((await (await fetch("live")).json()).live) location.href = "./"; } catch {}
}, 5000);</script>"""
    body = f"""{top}<h2 class=sr>{"En vivo ahora" if s else "Fuera del aire"}</h2>{stage}
<p class=info>Quedan <b>{left}</b> de {TICKETS} boletos esta semana.</p>{controls}
{moments()}{script}"""
    return shell("Dijkstra · En vivo desde NYC", body, on=bool(s))


def show_time(ts):
    d = datetime.fromtimestamp(ts, TZ)
    return f"{DIAS[d.weekday()]} {d.day}/{d.month} · {d:%H:%M}"


def moments():
    items = []
    for f in sorted(ALBUM.iterdir(), key=lambda f: int(f.stem) / (1000 if f.suffix == ".jpg" else 1), reverse=True):
        ts = int(f.stem) / (1000 if f.suffix == ".jpg" else 1)
        src = f"album/{f.name}"
        if f.suffix == ".jpg":
            media, kind = f'<img src="{src}" loading=lazy alt="Foto de Dijkstra en el show del {show_time(ts)}">', "Foto"
        else:  # #t=0.1 hace que Safari muestre un cuadro en vez de negro
            media, kind = f'<video src="{src}#t=0.1" controls muted playsinline preload=metadata></video>', "Show"
        items.append(f"<figure class=shot>{media}<figcaption><b>{kind}</b><span>{show_time(ts)}</span></figcaption></figure>")
    grid = (f'<div class=grid>{"".join(items)}</div>' if items else
            "<p class=empty>Todavía no hay nada. Cada show se graba solo.</p>")
    return f"<section aria-labelledby=momentos><h2 id=momentos>Momentos del show</h2>{grid}</section>"


async def live_status(req):
    return web.json_response({"live": bool(current_live())})


async def feed(req):
    async with lock:  # evita doble clic / dos personas al mismo tiempo
        now = time.time()
        if can_feed(now):
            raise web.HTTPFound("./")  # la portada ya dice por qué no se puede
        try:
            await petkit.feed()
        except Exception as e:
            print("feed:", repr(e))
            raise web.HTTPFound("./?m=err")
        db.execute("insert into feeds(friend, ts, week) values(?,?,?)", ("publico", int(now), week_of(now)))
        db.commit()
        try:
            s = await petkit.stream(LIVE)
            live.clear()
            live.update(s, until=now + LIVE, id=int(now))
            live["relay"] = asyncio.create_task(run_relay(LIVE))
        except Exception as e:  # la comida ya salió; solo falló el video
            print("live:", repr(e))
            raise web.HTTPFound("./?m=nocam")
    raise web.HTTPFound("./?m=ok")


async def on_start(app):
    await petkit.start()


async def agora_js(req):  # copia fija del SDK oficial de Agora (su CDN no permite verificar integridad)
    return web.FileResponse(Path(__file__).with_name("AgoraRTC_N-4.24.0.js"))


app = web.Application()
app.on_startup.append(on_start)
app.add_routes([
    web.get("/", page),
    web.post("/feed", feed),
    web.get("/live", live_status),
    web.get("/stream.mjpg", mjpeg),
    web.get("/relay", relay_page),
    web.get("/ingest", ingest),
    web.get("/agora.js", agora_js),
    web.get("/style.css", style),
    web.get("/dijkstra.jpg", photo),
    web.post("/clip", clip),
    web.post("/foto", foto),
    web.static("/album", ALBUM),
])

if __name__ == "__main__":
    web.run_app(app, port=PORT)
