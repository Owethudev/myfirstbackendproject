import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import {
  APPEARANCE_CHANGED,
  getAppearance,
  setAppearance,
} from "../services/appearance.ts";

function subscribe(callback: () => void) {
  window.addEventListener(APPEARANCE_CHANGED, callback);
  return () => window.removeEventListener(APPEARANCE_CHANGED, callback);
}

export function AppearanceToggle() {
  const dark = useSyncExternalStore(subscribe, getAppearance) === "dark";

  return (
    <button
      type="button"
      className="header-icon-button header-theme-toggle"
      aria-label="Dark mode"
      aria-pressed={dark}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setAppearance(dark ? "light" : "dark")}
    >
      {dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  );
}
