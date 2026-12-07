import { afterEach, describe, expect, it, vi } from "vitest";
import { dismissMobileKeyboard, resetMobilePagePosition } from "./mobileViewport.ts";

describe("mobile page viewport", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  const setTouch = (onTouchScreen: boolean) => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: onTouchScreen && query === "(any-pointer: coarse)",
    })));
  };

  it("dismisses the keyboard only for editable focus inside the old surface", () => {
    setTouch(true);
    const form = document.createElement("form");
    const password = document.createElement("input");
    password.type = "password";
    const unrelatedInput = document.createElement("input");
    const button = document.createElement("button");
    form.append(password, button);
    document.body.append(form, unrelatedInput);

    password.focus();
    dismissMobileKeyboard(form);
    expect(password).not.toHaveFocus();

    unrelatedInput.focus();
    dismissMobileKeyboard(form);
    expect(unrelatedInput).toHaveFocus();

    button.focus();
    dismissMobileKeyboard(form);
    expect(button).toHaveFocus();
  });

  it("resets normal touch scrolling without changing a manually zoomed view", () => {
    setTouch(true);
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal("visualViewport", { scale: 1.5 });
    resetMobilePagePosition();
    expect(scrollTo).not.toHaveBeenCalled();

    vi.stubGlobal("visualViewport", { scale: 1 });
    resetMobilePagePosition();
    expect(scrollTo).toHaveBeenCalledOnce();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: "instant" });

    setTouch(false);
    resetMobilePagePosition();
    expect(scrollTo).toHaveBeenCalledOnce();
  });
});
