import { useEffect, useState } from "react";

const KEY = "factupapa-christmas";
const EVENT = "factupapa-christmas-change";

/** Del 1 de diciembre al 6 de enero (Reyes), ambos incluidos. */
export function isChristmasSeason(date: Date = new Date()): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}

export type ChristmasChoice = "auto" | "off";

export function storedChristmasChoice(): ChristmasChoice {
  try {
    return localStorage.getItem(KEY) === "off" ? "off" : "auto";
  } catch {
    return "auto";
  }
}

export function setChristmasChoice(choice: ChristmasChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* sin almacenamiento: se queda en la sesión */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** true solo en temporada y si el usuario no la ha quitado. */
export function useChristmas(): boolean {
  const read = () => isChristmasSeason() && storedChristmasChoice() === "auto";
  const [active, setActive] = useState(read);
  useEffect(() => {
    const sync = () => setActive(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return active;
}
