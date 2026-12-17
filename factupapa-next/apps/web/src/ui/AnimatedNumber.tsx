import { useEffect, useRef, useState } from "react";
import { formatMoney } from "../utils/format";

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Anima de forma suave hacia `target` (cuenta progresiva). Sin movimiento si el usuario lo desactiva. */
export function useCountUp(target: number, durationMs = 700): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (!Number.isFinite(target) || reducedMotion() || from.current === target) {
      from.current = target;
      setValue(target);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(start + (target - start) * eased);
      if (p < 1) frame = requestAnimationFrame(tick);
      else from.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      from.current = target;
    };
  }, [target, durationMs]);
  return value;
}

export function AnimatedMoney({ value }: { value: string }) {
  const n = useCountUp(Number(value));
  return <span className="count-up">{formatMoney(Number.isFinite(n) ? n.toFixed(2) : value)}</span>;
}
