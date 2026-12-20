import { useEffect } from "react";

const BULBS = ["#e11d2e", "#f5b301", "#1f9d55", "#2f6fe4"];
const FLAKES = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 37 + 7) % 100}%`,
  size: 8 + ((i * 5) % 9),
  delay: `${(i * 1.7) % 12}s`,
  duration: `${14 + ((i * 3) % 10)}s`,
  drift: `${((i % 5) - 2) * 14}px`,
  glyph: i % 3 === 0 ? "•" : "❄",
}));

/** Guirnalda de luces (va en el flujo, arriba del todo) y copos decorativos. Nada es pulsable. */
export function ChristmasDecor() {
  useEffect(() => {
    document.documentElement.dataset.xmas = "1";
    return () => {
      delete document.documentElement.dataset.xmas;
    };
  }, []);
  return (
    <>
      <svg className="xmas-lights" viewBox="0 0 390 30" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M0 4 Q24 22 48 4 T96 4 T144 4 T192 4 T240 4 T288 4 T336 4 T390 4" fill="none" stroke="#3b4a3f" strokeWidth="1.5" />
        {Array.from({ length: 8 }, (_, i) => {
          const x = 24 + i * 48;
          return (
            <g key={i} className="xmas-bulb" style={{ animationDelay: `${i * 0.35}s` }}>
              <line x1={x} y1="15" x2={x} y2="18" stroke="#3b4a3f" strokeWidth="1.4" />
              <ellipse cx={x} cy="22" rx="4" ry="5" fill={BULBS[i % 4]} />
              <ellipse cx={x - 1.2} cy="20.4" rx="1.1" ry="1.7" fill="#fff" opacity=".6" />
            </g>
          );
        })}
      </svg>
      <div className="xmas-snowfall" aria-hidden="true">
        {FLAKES.map((flake, i) => (
          <span
            key={i}
            style={{
              left: flake.left,
              fontSize: flake.size,
              animationDelay: flake.delay,
              animationDuration: flake.duration,
              ["--drift" as string]: flake.drift,
            }}
          >
            {flake.glyph}
          </span>
        ))}
      </div>
    </>
  );
}

/** Gorro de Papá Noel para poner sobre el logo. */
export function SantaHat() {
  return (
    <svg className="xmas-hat" width="26" height="20" viewBox="0 0 104 84" aria-hidden="true" focusable="false">
      <path d="M10 76 C12 38 40 8 76 16 C68 24 72 34 82 42 C92 50 92 64 96 76 Z" fill="#d7263d" />
      <path d="M6 70 Q52 88 98 70 L98 80 Q52 98 6 80Z" fill="#fff" />
      <circle cx="80" cy="15" r="11" fill="#fff" />
    </svg>
  );
}
