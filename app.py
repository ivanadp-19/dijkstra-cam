"""Comida para el gato: tickets semanales + cámara en vivo, sin sonido, solo al servir comida.

Variables de entorno:
  PETKIT_USER, PETKIT_PASS, PETKIT_REGION (ej. MX), TZ (ej. America/Mexico_City)
  TICKETS_PER_WEEK=14 (para todos juntos)  FEED_AMOUNT=10  COOLDOWN_HOURS=3  LIVE_MINUTES=3  DATA_DIR=./data
  RELAY_FPS=8  RELAY_BROWSER=chrome (o chromium para probar sin Chrome)
  ALBUM_VIDEOS=40  ALBUM_FOTOS=300  -> cuántos se guardan (se borran los más viejos)
  FAKE_PETKIT=1  -> no toca el comedero real (para probar)
  NO_FOOD=1      -> comedero real, prende la cámara pero no suelta comida (para probar el en vivo)
"""
import asyncio, html, json, os, secrets, sqlite3, time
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
        return "Ya se usaron los tickets de esta semana. Se renuevan el lunes."
    last = db.execute("select max(ts) from feeds").fetchone()[0]
    if last and now - last < COOLDOWN:  # protege al gato de que le den seguido
        mins = int((COOLDOWN - (now - last)) / 60) + 1
        return f"El gato comió hace poco. Intenta en {mins} min."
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
    return web.json_response({"msg": "📸 Foto guardada en el álbum."})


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


# ---------- Web ----------
def current_live():
    return live if live and time.time() < live["until"] else None


async def page(req):
    now = time.time()
    msg = html.escape(req.query.get("msg", ""))
    left = TICKETS - used(now)
    blocked = can_feed(now)
    if s := current_live():
        main = f"""<div id=cam><img src="stream.mjpg" alt="Cámara en vivo del gato"></div>
<p><button id=snap>📸 Tomar foto</button> <span id=snapmsg class=dim></span></p>
<p class=dim id=left></p>
<script>const end = Date.now() + {int(s["until"] - now)} * 1000;
setInterval(() => {{ const n = Math.max(0, Math.round((end - Date.now()) / 1000));
  document.getElementById("left").textContent = `El en vivo se cierra en ${{n}} s`;
  if (!n) location.href = "./"; }}, 1000);
snap.onclick = async () => {{ snapmsg.textContent = (await (await fetch("foto", {{method: "post"}})).json()).msg; }};</script>"""
    elif blocked:
        main = f"<p class=dim>{html.escape(blocked)}</p>"
    else:
        main = "<form method=post action=feed><button>🍗 Darle de comer</button></form>"
    if not current_live():  # si alguien más le da de comer, la página se recarga sola y muestra el en vivo
        main += """<script>setInterval(async () => {
  if ((await (await fetch("live")).json()).live) location.href = "./";
}, 5000);</script>"""
    body = f"""<!doctype html><html lang=es><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<title>Comida para el gato</title>
<style>body{{font-family:system-ui;max-width:32rem;margin:2rem auto;padding:0 1rem}}
button{{font-size:1.3rem;padding:.8rem 1.4rem;border-radius:.6rem;border:0;background:#e8743b;color:#fff;cursor:pointer}}
#cam{{width:100%;aspect-ratio:16/9;border-radius:.6rem;overflow:hidden;
  background:#eee url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Ctext x='50%25' y='50%25' text-anchor='middle' fill='%23777' font-family='sans-serif'%3EConectando con la c%C3%A1mara...%3C/text%3E%3C/svg%3E") center/100% 100% no-repeat}}
#cam img{{width:100%;height:100%;object-fit:cover;display:block}}
.dim{{color:#777}}.msg{{background:#fff3cd;padding:.6rem;border-radius:.4rem}}</style>
<h1>🐱 Comida para el gato</h1>
{f'<p class=msg>{msg}</p>' if msg else ''}
<p>Quedan <b>{left}</b> de {TICKETS} tickets esta semana.</p>
{main}
<p><a href=album>📷 Ver el álbum</a> (fotos y videos de cada comida)</p>
<p class=dim>Cuando alguien le da de comer, todos ven la cámara en vivo, sin sonido, por {int(LIVE // 60)} minutos.</p></html>"""
    return web.Response(text=body, content_type="text/html")


async def album(req):
    items = []
    for f in sorted(ALBUM.iterdir(), key=lambda f: int(f.stem) / (1000 if f.suffix == ".jpg" else 1), reverse=True):
        ts = int(f.stem) / (1000 if f.suffix == ".jpg" else 1)
        when = datetime.fromtimestamp(ts, TZ).strftime("%d/%m %H:%M")
        src = f"album/{f.name}"
        media = (f'<img src="{src}" loading=lazy alt="Foto del gato">' if f.suffix == ".jpg"
                 else f'<video src="{src}" controls muted playsinline preload=metadata></video>')
        items.append(f"<figure>{media}<figcaption>{when}</figcaption></figure>")
    body = f"""<!doctype html><html lang=es><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Álbum del gato</title>
<style>body{{font-family:system-ui;max-width:48rem;margin:2rem auto;padding:0 1rem}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));gap:1rem}}
figure{{margin:0}}img,video{{width:100%;border-radius:.6rem;background:#eee;display:block}}
figcaption{{color:#777;font-size:.9rem}}</style>
<p><a href=./>← Volver</a></p><h1>📷 Álbum del gato</h1>
<div class=grid>{"".join(items) or "<p>Todavía no hay nada. Cada comida se graba sola.</p>"}</div></html>"""
    return web.Response(text=body, content_type="text/html")


async def live_status(req):
    return web.json_response({"live": bool(current_live())})


async def feed(req):
    async with lock:  # evita doble clic / dos personas al mismo tiempo
        now = time.time()
        if reason := can_feed(now):
            raise web.HTTPFound("./?msg=" + quote(reason))
        try:
            await petkit.feed()
        except Exception as e:
            print("feed:", repr(e))
            raise web.HTTPFound("./?msg=" + quote("No se pudo hablar con el comedero. No se gastó ningún ticket."))
        db.execute("insert into feeds(friend, ts, week) values(?,?,?)", ("publico", int(now), week_of(now)))
        db.commit()
        try:
            s = await petkit.stream(LIVE)
            live.clear()
            live.update(s, until=now + LIVE, id=int(now))
            live["relay"] = asyncio.create_task(run_relay(LIVE))
        except Exception as e:  # la comida ya salió; solo falló el video
            print("live:", repr(e))
            raise web.HTTPFound("./?msg=" + quote("¡Ya le serviste! Pero la cámara no quiso prenderse esta vez."))
    raise web.HTTPFound("./?msg=" + quote("¡Listo! Ya le serviste. Mira cómo llega a comer:"))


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
    web.post("/clip", clip),
    web.post("/foto", foto),
    web.get("/album", album),
    web.static("/album", ALBUM),
])

if __name__ == "__main__":
    web.run_app(app, port=PORT)
