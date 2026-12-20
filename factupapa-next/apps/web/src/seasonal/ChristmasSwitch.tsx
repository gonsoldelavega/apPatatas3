import { useState } from "react";
import { setChristmasChoice, storedChristmasChoice, type ChristmasChoice } from "./christmas";

/** Interruptor para quitar la decoración navideña en este dispositivo. */
export function ChristmasSwitch() {
  const [choice, setChoice] = useState<ChristmasChoice>(storedChristmasChoice);
  return (
    <div className="theme-switch" role="group" aria-label="Decoración navideña">
      {(
        [
          ["auto", "Navidad (auto)"],
          ["off", "Quitar"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={choice === value}
          className={choice === value ? "theme-switch__active" : ""}
          onClick={() => {
            setChoice(value);
            setChristmasChoice(value);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
