import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import type { UserProfile } from "../types.ts";
import { markAppTourCompleted } from "../services/appTour.ts";

type TourStep = {
  target: string;
  eyebrow: string;
  title: string;
  description: string;
  sections?: { heading: string; text: string }[];
};

const TOUR_STEPS: TourStep[] = [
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
    title: "Build a group and share the cost",
    description: "SNPL Groups are for developers who want to team up to buy useful tech tools at a lower cost per person. For example, developers can organize around an AI subscription and work together toward its target. The celebration icon opens events; the Groups icon opens group discovery.",
    sections: [
      {
        heading: "How collaboration works",
        text: "Discover a group or create one with a target and member limit. Ask to join; the owner reviews your request. Approved members can contribute toward the shared target and see the group’s progress.",
      },
      {
        heading: "Practice the real payment flow safely",
        text: "Contributions use Paystack’s hosted TEST checkout. The app initializes a test transaction, verifies its result with Paystack, then updates the group’s virtual balance and progress after successful verification. This lets you practice the real integration sequence using sandbox transactions.",
      },
      {
        heading: "Test amounts are not real funds",
        text: "Paystack TEST mode does not debit a real account or move real money. The group account is a virtual record in SNPL’s database, not a bank account or wallet. Balances and target progress shown during testing are sandbox figures only.",
      },
      {
        heading: "What happens after reaching the target",
        text: "Groups are designed to coordinate group purchases, such as developer tools and AI subscriptions. This app does not yet buy a subscription, pay a supplier, or connect real accounts. The current payment flow ends with a verified test transaction and a sandbox balance update.",
      },
    ],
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
  const closeButton = useRef<HTMLButtonElement>(null);
  const advanceButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
  }, []);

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
    document.querySelector<HTMLButtonElement>("[data-tour='header-tools'] .header-search-toggle")
      ?.focus({ preventScroll: true });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      finish();
      return;
    }
    if (event.key !== "Tab") return;

    if (event.shiftKey && event.target === closeButton.current) {
      event.preventDefault();
      advanceButton.current?.focus();
    } else if (!event.shiftKey && event.target === advanceButton.current) {
      event.preventDefault();
      closeButton.current?.focus();
    }
  };

  return createPortal(
    <div className="app-tour-layer" role="dialog" onKeyDown={handleKeyDown} aria-modal="true" aria-labelledby="app-tour-title" aria-describedby={step.sections ? "app-tour-description app-tour-group-explainer" : "app-tour-description"}>
      {!targetBounds ? <div className="app-tour-scrim app-tour-scrim-full" /> : <>
        <div className="app-tour-scrim" data-testid="app-tour-scrim-top" style={{ top: 0, left: 0, right: 0, height: targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-left" style={{ top: targetBounds.top, left: 0, width: targetBounds.left, height: targetBounds.bottom - targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-right" style={{ top: targetBounds.top, left: targetBounds.right, right: 0, height: targetBounds.bottom - targetBounds.top }} />
        <div className="app-tour-scrim" data-testid="app-tour-scrim-bottom" style={{ top: targetBounds.bottom, right: 0, bottom: 0, left: 0 }} />
      </>}
      <section className="app-tour-card">
        <div className="app-tour-heading">
          <p className="app-tour-eyebrow">{step.eyebrow}</p>
          <button type="button" className="app-tour-close" ref={closeButton} aria-label="Close tour" onClick={finish}><X size={18} /></button>
        </div>
        <h2 id="app-tour-title">{step.title}</h2>
        <p id="app-tour-description">{step.description}</p>
        {step.sections ? <div className="app-tour-group-explainer" id="app-tour-group-explainer">
          {step.sections.map((section) => <section key={section.heading}>
            <h3>{section.heading}</h3>
            <p>{section.text}</p>
          </section>)}
        </div> : null}
        <div className="app-tour-footer">
          <span aria-live="polite">{stepIndex + 1} of {TOUR_STEPS.length}</span>
          <div>
            <button type="button" className="app-tour-skip" onClick={finish}>Skip intro</button>
            <button type="button" className="app-tour-next" ref={advanceButton} onClick={() => stepIndex === TOUR_STEPS.length - 1 ? finish() : setStepIndex((current) => current + 1)}>
              {stepIndex === TOUR_STEPS.length - 1 ? "Done" : "Next"}<ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
