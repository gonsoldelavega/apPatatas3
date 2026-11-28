import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";

const format = (value: number) => String(Math.round(value * 10_000) / 10_000).replace(".", ",");

interface NumberStepperProps {
  label: string;
  unit: string;
  value: number;
  step: number;
  onChange: (value: number) => void;
  /** Deslizador opcional debajo del campo. */
  slider?: { min: number; max: number };
  hint?: string;
}

/** Campo numérico grande con − y + para ir probando cifras con el dedo. */
export function NumberStepper({ label, unit, value, step, onChange, slider, hint }: NumberStepperProps) {
  const id = useId();
  const [text, setText] = useState(format(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(format(value));
  }, [value, focused]);

  const bump = (direction: 1 | -1) => {
    const next = Math.max(0, Math.round((value + direction * step) * 1_000_000) / 1_000_000);
    setText(format(next));
    onChange(next);
  };

  return (
    <div className="calc-field">
      <label htmlFor={id}>{label}</label>
      <div className="calc-stepper">
        <button type="button" aria-label={`Bajar ${label}`} onClick={() => bump(-1)}>
          <Minus aria-hidden="true" />
        </button>
        <span className="calc-stepper__input">
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setText(format(value));
            }}
            onChange={(event) => {
              setText(event.target.value);
              const parsed = Number(event.target.value.replace(/\s/g, "").replace(",", "."));
              if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed);
            }}
          />
          <span aria-hidden="true">{unit}</span>
        </span>
        <button type="button" aria-label={`Subir ${label}`} onClick={() => bump(1)}>
          <Plus aria-hidden="true" />
        </button>
      </div>
      {slider ? (
        <input
          className="calc-slider"
          type="range"
          aria-label={`${label}: deslizador`}
          min={slider.min}
          max={slider.max}
          step={step}
          value={Math.min(slider.max, Math.max(slider.min, value))}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      ) : null}
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}
