export type Appearance = "light" | "dark";

export const APPEARANCE_KEY = "snpl:appearance";
export const APPEARANCE_CHANGED = "snpl:appearance-changed";

export function applyAppearance(mode: Appearance): void {
  document.documentElement.dataset.theme = mode;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute("content", mode === "dark" ? "#101b1d" : "#e3f6f4");
}

export function getAppearance(): Appearance {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function setAppearance(mode: Appearance): void {
  applyAppearance(mode);
  try {
    window.localStorage.setItem(APPEARANCE_KEY, mode);
  } catch {
    // The current page can still switch when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(APPEARANCE_CHANGED));
}

export function observeStoredAppearance(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== APPEARANCE_KEY && event.key !== null) return;
    try {
      if (!event.storageArea || event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    applyAppearance(event.newValue === "dark" ? "dark" : "light");
    window.dispatchEvent(new Event(APPEARANCE_CHANGED));
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
