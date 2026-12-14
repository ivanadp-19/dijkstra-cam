import Marquee from "./Marquee.jsx";
import { actions } from "./gestures.js";
import poster from "./dijkstra.jpg";
import { useCallback, useEffect, useRef, useState } from "react";

// ---------- datos: el servidor de Python manda todo el estado en /api/state ----------
function useShow() {
  const [state, setState] = useState(null);
  const [offline, setOffline] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("api/state", { cache: "no-store" });
      setState(await r.json());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 4000); // si alguien toca la campana, todos pasan al en vivo
    return () => clearInterval(id);
  }, [refresh]);
  return [state, setState, refresh, offline];
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const waitText = (ms) => {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
};

// ---------- dibujos ----------
const Icon = ({ d, children }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {d && <path d={d} />}
    {children}
  </svg>
);
const Bell = () => <Icon d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />;
const Camera = () => (
  <Icon d="M4 8h3l2-3h6l2 3h3v11H4z">
    <circle cx="12" cy="13" r="3.5" />
  </Icon>
);

// ---------- escenario ----------
function LiveFeed({ flash }) {
  const img = useRef(null);
  const stage = useRef(null);
  useEffect(() => {
    if (!flash) return; // flash de cámara: se reinicia la animación sin tocar el video
    stage.current.classList.remove("flash");
    void stage.current.offsetWidth;
    stage.current.classList.add("flash");
  }, [flash]);
  const [trouble, setTrouble] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => img.current && !img.current.naturalWidth && setTrouble(true), 20000);
    const onVis = () => {
      // no gastar internet con la pestaña escondida
      if (document.hidden) img.current.src = "";
      else {
        setTrouble(false);
        img.current.src = "stream.mjpg?" + Date.now();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  return (
    <div className="stage live" ref={stage}>
      <img ref={img} src="stream.mjpg" alt="Dijkstra en vivo, sin sonido" onError={() => !document.hidden && setTrouble(true)} />
      <span className="tag on">En vivo</span>
      <div className="chyron"><b>Dijkstra</b></div>
      {trouble && (
        <div className="trouble">
          <p>Sin señal de la cámara.</p>
        </div>
      )}
    </div>
  );
}

function OffAir({ photo }) {
  const slot = useRef(null);
  const largeSlot = useRef(null);
  const dialog = useRef(null);
  const canvas = useRef(null);
  const animation = useRef(null);
  const pending = useRef(null);
  const [fallback, setFallback] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [angle, setAngle] = useState(0);
  const [portrait, setPortrait] = useState(false);
  const still = fallback || (photo && showPhoto);

  useEffect(() => {
    if (still) return;
    let active = true;
    const target = document.createElement("canvas");
    target.setAttribute("aria-hidden", "true");
    canvas.current = target;
    slot.current.append(target);
    const usePoster = () => {
      if (active) {
        dialog.current?.close();
        setFallback(true);
      }
    };
    target.addEventListener("webglcontextlost", usePoster);
    import("./dijkstra.js").then(({ mount }) => {
      if (!active) return;
      animation.current = mount(target);
      if (pending.current) animation.current.play(pending.current);
      pending.current = null;
    }).catch(usePoster);
    return () => {
      active = false;
      target.removeEventListener("webglcontextlost", usePoster);
      animation.current?.dispose();
      animation.current = null;
      pending.current = null;
      canvas.current = null;
      target.remove();
    };
  }, [still]);

  useEffect(() => {
    animation.current?.rotate(angle * Math.PI / 180, portrait);
  }, [angle, portrait]);

  function play(name) {
    if (animation.current) animation.current.play(name);
    else pending.current = name;
  }

  // Move the same WebGL canvas between both views. No second renderer,
  // reloaded fur, or interruption of the gesture in progress.
  function enlarge() {
    if (!canvas.current) return;
    largeSlot.current.append(canvas.current);
    dialog.current.showModal();
    setExpanded(true);
  }

  function restore() {
    if (canvas.current) slot.current?.append(canvas.current);
    setExpanded(false);
    setAngle(0);
    setPortrait(false);
  }

  const stageButton = (ref) => (
    <button ref={ref} className="nap" type="button" aria-label="Acariciar a Dijkstra"
      style={{ backgroundImage: `url(${poster})` }}
      onClick={e => { if (!e.detail || !animation.current) play("pet"); }} />
  );
  const controls = (
    <div className="tricks" role="group" aria-label="Jugar con Dijkstra">
      {["five", "pet", "play"].map(key => (
        <button key={key} type="button" onClick={() => play(key)}>{actions[key]}</button>
      ))}
      <select aria-label="Más gestos" value="" onChange={e => play(e.target.value)}>
        <option value="" disabled>Más</option>
        {Object.entries(actions).slice(3).map(([key, text]) => (
          <option key={key} value={key}>{text}</option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <div className="stage off">
        {still ? <img src={photo ? "dijkstra.jpg" : poster} alt="Dijkstra dormido" /> : stageButton(slot)}
        <span className="tag off">Fuera del aire</span>
        <div className="chyron"><b>Dijkstra</b></div>
        <div className="view-switch">
          {photo && !fallback && (
            <button type="button" onClick={() => setShowPhoto(!showPhoto)}>
              {showPhoto ? "Ver en 3D" : "Ver foto"}
            </button>
          )}
          {!still && (
            <button type="button" aria-label="Ampliar a Dijkstra" title="Ampliar" onClick={enlarge}>
              <Icon d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6" />
            </button>
          )}
        </div>
      </div>
      {!still && !expanded && controls}
      {!still && (
        <dialog ref={dialog} className="cat-viewer" aria-label="Dijkstra en 3D" onClose={restore}>
          <div className="view-tools">
            <label>Girar <input type="range" min="-180" max="180" value={angle}
              onChange={e => setAngle(Number(e.target.value))} /></label>
            <button type="button" aria-pressed={portrait} onClick={() => setPortrait(!portrait)}>
              {portrait ? "Cuerpo entero" : "Primer plano"}
            </button>
            <button type="button" onClick={() => dialog.current.close()} aria-label="Cerrar" autoFocus>
              <Icon d="M5 5l14 14M5 19L19 5" />
            </button>
          </div>
          <div className="stage">{stageButton(largeSlot)}</div>
          {expanded && controls}
        </dialog>
      )}
    </>
  );
}

// ---------- álbum: polaroids, las nuevas caen desde arriba ----------
const tilt = (ts) => (((Math.floor(ts) * 2654435761) >>> 0) % 50) / 10 - 2.5; // siempre la misma inclinación para cada foto

function Moments({ album }) {
  const seen = useRef(null);
  const last = useRef({ album: null, fresh: new Set() });
  if (last.current.album !== album) { // solo cuando llega un álbum nuevo; el reloj no borra la animación
    const prev = seen.current;
    last.current = { album, fresh: new Set(prev ? album.filter((i) => !prev.has(i.src)).map((i) => i.src) : []) };
    seen.current = new Set(album.map((i) => i.src));
  }
  const fresh = last.current.fresh;
  return (
    <section aria-labelledby="momentos">
      <h2 id="momentos">Momentos del show</h2>
      {album.length ? (
        <div className="grid">
          {album.map((i) => (
            <figure key={i.src} className={"shot" + (fresh.has(i.src) ? " new" : "")} style={{ "--r": tilt(i.ts) + "deg" }}>
              {i.kind === "foto" ? (
                <img src={i.src} loading="lazy" alt={`Foto de Dijkstra, ${i.when}`} />
              ) : (
                <video src={i.src + "#t=0.1"} controls muted playsInline preload="metadata" />
              )}
              <figcaption>
                <b>{i.kind === "foto" ? "Foto" : "Show"}</b>
                <span>{i.when}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <p className="empty">Todavía no hay nada. Cada show se graba solo.</p>
      )}
    </section>
  );
}

// ---------- página ----------
export default function App() {
  const [state, setState, refresh, offline] = useShow();
  const now = useNow();
  const [msg, setMsg] = useState("");
  const [ringing, setRinging] = useState(false);
  const [snapMsg, setSnapMsg] = useState("");
  const [flash, setFlash] = useState(0);

  const live = state?.live && state.live.ends > now ? state.live : null;
  const wait = !live && state?.next && state.next > now ? state.next - now : 0;
  useEffect(() => {
    if (state?.live && state.live.ends <= now) refresh(); // se acabó el show
  }, [state, now, refresh]);

  const ring = async () => {
    setRinging(true);
    setMsg("");
    try {
      const r = await fetch("api/feed", { method: "POST" });
      const d = await r.json();
      setMsg(d.msg);
      setState(d.state);
    } catch {
      setMsg("Sin conexión. Intenta otra vez.");
    }
    setRinging(false);
  };

  const snap = async () => {
    try {
      const r = await fetch("foto", { method: "POST" });
      setSnapMsg((await r.json()).msg);
      if (r.ok) {
        setFlash(Date.now());
        refresh(); // la foto nueva cae en el álbum
      }
    } catch {
      setSnapMsg("No se pudo tomar la foto. Intenta otra vez.");
    }
  };

  const secs = live ? Math.max(0, Math.round((live.ends - now) / 1000)) : 0;
  return (
    <>
      <header className="top">
        <Marquee live={!!live} />
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet="skyline.svg?v=3#still" />
          <img className="sky" src="skyline.svg?v=3" alt="" />
        </picture>
      </header>
      <main>
        {(msg || offline) && (
          <p className="msg" role="status">
            {offline ? "Sin conexión con el show. Reintentando…" : msg}
          </p>
        )}
        {!state ? (
          <div className="stage" aria-busy="true" />
        ) : live ? (
          <>
            <LiveFeed flash={flash} />
            <div className="row">
              <button className="btn ghost" type="button" onClick={snap}>
                <Camera />
                Tomar foto
              </button>
              <span className="clock">
                Termina en {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
              </span>
            </div>
            <p className="status" role="status">{snapMsg}</p>
          </>
        ) : (
          <OffAir photo={state.photo} />
        )}
        {state && (
          <>
            <p className="info">
              Quedan <b>{state.left}</b> de {state.total} boletos esta semana.
            </p>
            {!live &&
              (state.soldOut ? (
                <p className="wait">No quedan boletos esta semana. Se renuevan el lunes.</p>
              ) : wait ? (
                <p className="wait">Próximo show en {waitText(wait)}.</p>
              ) : (
                <button className={"btn" + (ringing ? " ringing" : "")} type="button" onClick={ring} disabled={ringing}>
                  <Bell />
                  {ringing ? "Sonando…" : "Tocar la campana"}
                </button>
              ))}
            <Moments album={state.album} />
          </>
        )}
      </main>
    </>
  );
}
