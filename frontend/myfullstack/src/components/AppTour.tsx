import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import type { UserProfile } from "../types.ts";
import { markAppTourCompleted } from "../services/appTour.ts";

const TOUR_STEPS = [
  {
    target: "[data-tour='feed']",
    eyebrow: "01 / YOUR COMMUNITY",
    title: "Start with the feed",
    description: "Browse projects shared by SNPL members. Open a post’s details or comments to learn more and join the conversation.",
  },
  {
    target: "[data-tour='post-layout']",
    eyebrow: "02 / FIND YOUR VIEW",
    title: "Choose grid or list",
    description: "Grid is the default. Switch to List when you want more of each project’s description visible at once.",
  },
  {
    target: "[data-tour='community-nav']",
    eyebrow: "03 / EXPLORE",
    title: "Events and groups",
    description: "Use the celebration icon for community events. Groups lets you discover projects to join or create your own group.",
  },
  {
    target: "[data-tour='header-tools']",
    eyebrow: "04 / MAKE IT YOURS",
    title: "Search and your account",
    description: "Search projects or events from the header. Sign in to publish, comment, manage your profile, and use member features.",
  },
];

type AppTourProps = { user: UserProfile | null; onFinish: () => void };

export function AppTour({ user, onFinish }: AppTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetBounds, setTargetBounds] = useState<{ top: number; left: number; right: number; bottom: number } | null>(null);
  const step = TOUR_STEPS[stepIndex];

  useEffect(() => {
    const target = document.querySelector(step.target);
    target?.classList.add("app-tour-highlight");
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    const measureTarget = () => {
      if (!target) {
        setTargetBounds(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      setTargetBounds({
        top: Math.max(0, Math.min(window.innerHeight, rect.top - 8)),
        left: Math.max(0, Math.min(window.innerWidth, rect.left - 8)),
        right: Math.max(0, Math.min(window.innerWidth, rect.right + 8)),
        bottom: Math.max(0, Math.min(window.innerHeight, rect.bottom + 8)),
      });
    };
    const animationFrame = window.requestAnimationFrame(measureTarget);
    const settleTimer = window.setTimeout(measureTarget, 350);
    window.addEventListener("resize", measureTarget);
    window.addEventListener("scroll", measureTarget, true);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", measureTarget);
      window.removeEventListener("scroll", measureTarget, true);
      target?.classList.remove("app-tour-highlight");
    };
  }, [step]);

  const finish = () => {
    markAppTourCompleted(user);
    onFinish();
  };

  return createPortal(
    <div className="app-tour-layer" role="dialog" aria-modal="true" aria-labelledby="app-tour-title" aria-describedby="app-tour-description">
      {!targetBounds ? <div className="app-tour-scrim app-tour-scrim-full" /> : <>
        <div className="app-tour-scrim" data-testid="app-tour-scrim-top" style={{ top: 0, left: 0, right: 0, height: targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-left" style={{ top: targetBounds.top, left: 0, width: targetBounds.left, height: targetBounds.bottom - targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-right" style={{ top: targetBounds.top, left: targetBounds.right, right: 0, height: targetBounds.bottom - targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-bottom" style={{ top: targetBounds.bottom, right: 0, bottom: 0, left: 0 }} />
      </>}
      <section className="app-tour-card">
        <div className="app-tour-heading">
          <p className="app-tour-eyebrow">{step.eyebrow}</p>
          <button type="button" className="app-tour-close" aria-label="Close tour" onClick={finish}><X size={18} /></button>
        </div>
        <h2 id="app-tour-title">{step.title}</h2>
        <p id="app-tour-description">{step.description}</p>
        <div className="app-tour-footer">
          <span aria-live="polite">{stepIndex + 1} of {TOUR_STEPS.length}</span>
          <div>
            <button type="button" className="app-tour-skip" onClick={finish}>Skip intro</button>
            <button type="button" className="app-tour-next" onClick={() => stepIndex === TOUR_STEPS.length - 1 ? finish() : setStepIndex((current) => current + 1)}>
              {stepIndex === TOUR_STEPS.length - 1 ? "Done" : "Next"}<ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
