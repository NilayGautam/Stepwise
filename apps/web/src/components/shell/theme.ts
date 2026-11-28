/**
 * Theme handling. The user's choice ("system", "light", or "dark") is saved in localStorage, and
 * the <html> element always carries the resolved theme as data-theme="light" | "dark", so the CSS
 * only needs one palette per theme.
 */
export type ThemeChoice = "system" | "light" | "dark";

const KEY = "stepwise-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function readTheme(): ThemeChoice {
  if (typeof window === "undefined") return "system";
  const value = window.localStorage.getItem(KEY);
  return value === "light" || value === "dark" ? value : "system";
}

/** Reading a computed style makes the browser apply pending style changes now. */
function flushStyles(element: Element): string {
  return getComputedStyle(element).colorScheme;
}

function resolve(choice: ThemeChoice): "light" | "dark" {
  if (choice !== "system") return choice;
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

export function applyTheme(choice: ThemeChoice) {
  if (choice === "system") window.localStorage.removeItem(KEY);
  else window.localStorage.setItem(KEY, choice);
  // Switch instantly: without this, every element with a color transition fades separately.
  const pause = document.createElement("style");
  pause.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(pause);
  document.documentElement.setAttribute("data-theme", resolve(choice));
  flushStyles(document.documentElement);
  requestAnimationFrame(() => pause.remove());
}

/** Keep "System" in sync when the OS switches between light and dark. */
export function followSystemTheme(): () => void {
  const media = window.matchMedia(DARK_QUERY);
  const onChange = () => {
    if (readTheme() === "system") applyTheme("system");
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Inline script that sets the resolved theme before first paint (no flash). */
export const themeScript = `(function(){try{var t=localStorage.getItem("${KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("${DARK_QUERY}").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","light")}})()`;
