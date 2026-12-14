import { memo } from "react";

// Letras trazadas a mano. El mismo contorno forma el relieve, el halo y el tubo.
export default memo(function Marquee({ live }) {
  return (
    <h1 className={live ? "sign on" : "sign"} aria-label="Dijkstra · En vivo desde NYC">
      <svg viewBox="0 0 520 190" aria-hidden="true" fill="none" strokeLinejoin="round">
        <defs>
          <linearGradient id="enamel" x2="0" y2="1">
            <stop stopColor="#293773" />
            <stop offset=".23" stopColor="#111d48" />
            <stop offset=".76" stopColor="#120f2d" />
            <stop offset="1" stopColor="#29306a" />
          </linearGradient>
          <linearGradient id="brass" x2="0" y2="1">
            <stop stopColor="#ffda72" />
            <stop offset=".25" stopColor="#f9933e" />
            <stop offset=".56" stopColor="#ffe6a1" />
            <stop offset=".84" stopColor="#d2642a" />
            <stop offset="1" stopColor="#ffca68" />
          </linearGradient>
          <linearGradient id="glassRed" x2="0" y2="1">
            <stop stopColor="#f64328" />
            <stop offset=".48" stopColor="#cd1125" />
            <stop offset="1" stopColor="#f93217" />
          </linearGradient>
          <filter id="neonGlow" x="-30%" y="-65%" width="160%" height="230%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <g id="fins">
            <path d="M54 49H4v12l10 4v13l9 3v13l9 4v13l9 4v12l18 6" fill="#111638" stroke="#2360dc" strokeWidth="3" />
            <path d="M57 53H6m51 16H16m41 16H25m32 16H34m23 16H43" stroke="#346bff" strokeWidth="8" />
            <path d="M57 53H6m51 16H16m41 16H25m32 16H34m23 16H43" stroke="#95efff" strokeWidth="2.5" />
            <path d="M57 60H6m51 16H16m41 16H25m32 16H34m23 16H43" stroke="#3985ff" strokeWidth="2" />
          </g>
          <path id="frame" d="M45 53q14 0 14-16H461q0 16 14 16v96q-14 0-14 16H59q0-16-14-16z" />
          <path
            id="letters"
            fillRule="evenodd"
            d="
            M68 51h21q25 0 25 23v20q0 23-25 23H68z M82 63v42h7q11 0 11-12V75q0-12-11-12z
            M126 51h13v66h-13z
            M176 51h14v47q0 20-20 20t-20-20v-7h13v7q0 8 7 8t6-8z
            M202 51h14v26l17-26h15l-20 30 21 36h-16l-14-25-3 5v20h-14z
            M299 71h-13v-3q0-7-8-7t-8 7c0 13 30 10 30 32q0 18-22 18t-22-20v-3h13v4q0 8 9 8t9-7c0-13-30-10-30-32q0-18 21-18t21 19z
            M309 51h41v12h-14v54h-13V63h-14z
            M360 51h21q22 0 22 21 0 14-11 18l13 27h-15l-11-25h-5v25h-14z M374 63v18h7q8 0 8-9t-8-9z
            M410 117l16-66h17l16 66h-14l-3-14h-15l-3 14z M429 92h11l-5.5-27z"
          />
          <path id="burst" d="M0-13L2-3 9-7 4-1 14 0 4 2 9 7 2 4 0 13-2 4-9 7-4 2-14 0-4-1-9-7-2-3Z" fill="#ffe792" />
          <path id="bulbs" d="M65 41H455M455 161H65M49 146v-90M471 56v90" strokeLinecap="round" />
        </defs>

        {/* Remate escalonado y aletas laterales */}
        <use href="#fins" />
        <use href="#fins" transform="translate(520) scale(-1 1)" />
        <path
          d="M72 37V27h83v-7h48v-6h34V8h46v6h34v6h48v7h83v10"
          fill="url(#enamel)"
          stroke="#3368f4"
          strokeWidth="4"
        />
        <path d="M78 32h364M161 25h198M209 18h102M242 12h36" stroke="#6ddcff" strokeWidth="2" />
        <path d="M228 35l17-19h30l17 19" fill="#141538" stroke="url(#brass)" strokeWidth="3" />
        <use href="#burst" transform="translate(260 23) scale(1.6)" filter="url(#neonGlow)" />
        <use href="#burst" transform="translate(260 23) scale(1.38)" />
        <path d="M50 158l30 20h360l30-20" fill="#121334" stroke="#2e66ed" strokeWidth="4" />
        <path d="M75 173h370M93 179h334" stroke="#70dbff" strokeWidth="2" />
        <path d="M99 185h322" stroke="#406aff" strokeWidth="3" />

        {/* Borde de bombillas */}
        <use href="#frame" fill="url(#enamel)" stroke="#10132b" strokeWidth="11" />
        <use href="#frame" stroke="url(#brass)" strokeWidth="6" />
        <use href="#frame" stroke="#fff3ac" strokeWidth="1.5" />
        <g strokeDasharray=".1 9.9">
          <use href="#bulbs" stroke="#ff722d" strokeWidth="7" filter="url(#neonGlow)" />
          <use href="#bulbs" stroke="#ffac4c" strokeWidth="4.2" />
          <use href="#bulbs" className="bulbs" stroke="#fffbd6" strokeWidth="3" />
        </g>

        {/* Neón sobre fondo esmaltado */}
        <g transform="translate(-3 0)">
          <use href="#letters" fill="#7e0a20" stroke="#430c28" strokeWidth="5" y="4" />
          <use href="#letters" fill="#ff2b19" stroke="#fe2014" strokeWidth="5" filter="url(#neonGlow)" />
          <use href="#letters" fill="url(#glassRed)" stroke="#ff3820" strokeWidth="4" />
          <use href="#letters" stroke="#ffe4a9" strokeWidth="1.8" />
        </g>
        <path d="M67 128h386" stroke="#275cff" strokeWidth="5" />
        <path d="M67 128h386" stroke="#70e5ff" strokeWidth="1.8" />
        <use href="#burst" transform="translate(86 145) scale(.75)" />
        <use href="#burst" transform="translate(434 145) scale(.75)" />
        <text
          x="260"
          y="153"
          textAnchor="middle"
          textLength="306"
          lengthAdjust="spacingAndGlyphs"
          fill="#fff3d6"
          fontSize="22"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="system-ui,sans-serif"
        >
          EN VIVO DESDE NYC
        </text>
      </svg>
    </h1>
  );
});
