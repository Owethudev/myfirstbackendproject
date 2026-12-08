const nonTextInputTypes = new Set([
  "button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit",
]);

const isTouchViewport = () => window.matchMedia?.("(any-pointer: coarse)").matches === true;

export function dismissMobileKeyboard(within: Element) {
  if (!isTouchViewport()) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !within.contains(active)) return;

  const isTextInput = active instanceof HTMLInputElement && !nonTextInputTypes.has(active.type);
  if (isTextInput || active instanceof HTMLTextAreaElement || active.isContentEditable) active.blur();
}

export function isMobileViewportZoomed() {
  return (window.visualViewport?.scale ?? 1) > 1.02;
}

export function resetMobilePagePosition() {
  if (!isTouchViewport() || isMobileViewportZoomed()) return;

  // Do not animate from the old form's position or interfere with deliberate pinch zoom.
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}
