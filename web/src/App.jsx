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

function SleepingCat() {
  const [peek, setPeek] = useState(false);
  const wake = () => {
    setPeek(true);
    setTimeout(() => setPeek(false), 1400); // abre un ojo y se vuelve a dormir
  };
  return (
    <button className={"nap" + (peek ? " peeking" : "")} type="button" aria-label="Dijkstra dormido" onClick={wake}>
      <svg className="cat" viewBox="0 0 200 120" aria-hidden="true">
        <g fill="none" stroke="#e9a23b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <g className="breathe">
            <path d="M44 104C30 74 62 44 112 44C162 44 190 72 180 104Z" fill="#33271e" />
            <path d="M124 52q5 8 0 15M140 51q5 9 0 17M156 55q5 8 0 14" strokeWidth="2" />
            <path d="M178 102c18 2 14 14-22 12c-18-1-30-4-34-8" fill="#33271e" />
          </g>
          <path d="M30 100C22 80 28 60 50 55L48 35L66 49C72 47 82 47 88 49L106 35L104 56C122 62 124 84 114 100Z" fill="#33271e" />
          <path d="M53 44l4 8M101 44l-4 8" strokeWidth="2" />
          <path d="M50 77q7 6 14 0" />
          <path className="shut" d="M80 77q7 6 14 0" />
          <g className="peek">
            <ellipse cx="87" cy="76" rx="6" ry="5" fill="#e9a23b" stroke="none" />
            <ellipse cx="87" cy="76" rx="1.6" ry="4.2" fill="#1b1410" stroke="none" />
          </g>
          <path d="M68 85h8l-4 4zM72 89q-4 5-9 2M72 89q4 5 9 2" strokeWidth="2" />
          <path d="M44 86H24M44 91l-17 5M100 86h20M100 91l17 5" stroke="#d8c6a6" strokeWidth="1.5" />
          <path d="M52 104q7-8 14 0M78 104q7-8 14 0" fill="#33271e" />
        </g>
      </svg>
    </button>
  );
}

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
  return (
    <div className="stage off">
      {photo ? <img src="dijkstra.jpg" alt="Dijkstra dormido" /> : <SleepingCat />}
      <span className="tag off">Fuera del aire</span>
      <div className="chyron"><b>Dijkstra</b></div>
    </div>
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
        <h1 className={"sign" + (live ? " on" : "")}>
          <span className="name">Dijkstra</span>
          <small>En vivo desde NYC</small>
        </h1>
        <img className="sky" src="skyline.svg?v=2" alt="" />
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
