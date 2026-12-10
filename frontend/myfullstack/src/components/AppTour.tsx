import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, ArrowRight, BriefcaseBusiness, Check, Compass, FolderOpen, LayoutGrid,
  List, PartyPopper, Search, Users, X,
} from "lucide-react";
import type { UserProfile } from "../types.ts";
import { markAppTourCompleted } from "../services/appTour.ts";
import "./onboarding.css";

const destinations = [
  { key: "projects", label: "Projects", route: "/", icon: FolderOpen, description: "Explore portfolios and projects shared by the community." },
  { key: "events", label: "Events", route: "/events", icon: PartyPopper, description: "Find upcoming tech events and meetups." },
  { key: "jobs", label: "Tech Jobs", route: "/tech-jobs", icon: BriefcaseBusiness, description: "Browse early-career roles and internships." },
  { key: "groups", label: "Groups", route: "/groups", icon: Users, description: "Discover people working toward a shared goal." },
] as const;

type Destination = (typeof destinations)[number];
type DestinationKey = Destination["key"];
type Layout = "grid" | "current";
type Step = "welcome" | "overview" | "interests" | "start" | "layout" | "review" | "ready";
type EditableStep = "interests" | "start" | "layout";
export type TourResult = { layout: Layout; destination?: Destination["route"] };
type AppTourProps = {
  user: UserProfile | null;
  initialLayout: Layout;
  initialDestination: "projects" | "events";
  onFinish: (result?: TourResult) => void;
};

const steps: Step[] = ["welcome", "overview", "interests", "start", "layout", "review", "ready"];
const headings: Record<Step, [string, string]> = {
  welcome: ["Make your next move in tech", "Share what you’re building, find your people, and see what’s next."],
  overview: ["Your tech community, in one place", "Explore what you can do on SNPL PORT."],
  interests: ["What brings you here?", "Pick any interests. We’ll suggest where to start."],
  start: ["Where do you want to start?", "Pick the page you’d like to open after this tour."],
  layout: ["Choose your project view", "See more at a glance with Grid, or read more detail with List."],
  review: ["Here’s your starting plan", "Check your choices before you head into the app."],
  ready: ["You’re all set", "Your community is ready when you are."],
};

function WelcomeArt() {
  return (
    <div className="snpl-onboard-art" aria-hidden="true">
      <span className="snpl-onboard-orbit" />
      <span className="snpl-onboard-art-chip snpl-onboard-art-chip--top"><PartyPopper size={14} /> Upcoming events</span>
      <div className="snpl-onboard-art-main">
        <span><FolderOpen size={16} /> Community projects</span>
        <strong>What are you building?</strong>
        <span className="snpl-onboard-art-lines"><i /><i /><i /></span>
      </div>
      <span className="snpl-onboard-art-chip snpl-onboard-art-chip--bottom"><BriefcaseBusiness size={14} /> Tech Jobs</span>
    </div>
  );
}

function OptionRow({ option, kind, group, checked, choose }: {
  option: Destination;
  kind: "checkbox" | "radio";
  group: string;
  checked: boolean;
  choose: () => void;
}) {
  const Icon = option.icon;
  return (
    <label className="snpl-onboard-choice" data-selected={checked}>
      <input name={group} type={kind} checked={checked} onChange={choose} />
      <span className="snpl-onboard-icon" aria-hidden="true"><Icon size={17} /></span>
      <span className="snpl-onboard-choice-copy"><strong>{option.label}</strong><small>{option.description}</small></span>
      <span className={`snpl-onboard-indicator snpl-onboard-indicator--${kind}`} aria-hidden="true">{checked ? <Check size={13} /> : null}</span>
    </label>
  );
}

function LayoutPreview({ layout }: { layout: Layout }) {
  return <span aria-hidden="true" className={`snpl-onboard-mini-layout snpl-onboard-mini-layout--${layout}`}><i /><i /><i /><i /></span>;
}

export function AppTour({ user, initialLayout, initialDestination, onFinish }: AppTourProps) {
  const [step, setStep] = useState<Step>("welcome");
  const [interests, setInterests] = useState<DestinationKey[]>([]);
  const [chosenDestination, setChosenDestination] = useState<DestinationKey | null>(null);
  const [layout, setLayout] = useState<Layout>(initialLayout);
  const [editing, setEditing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = destinations.filter(({ key }) => interests.includes(key));
  const destination = destinations.find(({ key }) => key === (chosenDestination ?? interests[0] ?? initialDestination))!;
  const DestinationIcon = destination.icon;
  const hasProgress = ["interests", "start", "layout", "review"].includes(step);
  const progress = Math.max(0, Math.min(4, steps.indexOf(step) - 1));
  const [title, description] = headings[step];
  const thanks = user ? "Use the + button on the Feed to share your first project." : "You can browse as a guest and sign in when you’re ready to post or save projects.";

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    return () => {
      if (element.open && typeof element.close === "function") element.close();
      else element.removeAttribute("open");
    };
  }, []);

  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const finish = (result?: TourResult) => {
    const element = dialog.current;
    if (element?.open && typeof element.close === "function") element.close();
    else element?.removeAttribute("open");
    markAppTourCompleted(user);
    onFinish(result);
  };

  const next = () => {
    if (editing) {
      setEditing(false);
      setStep("review");
    } else {
      setStep(steps[steps.indexOf(step) + 1]);
    }
  };

  const back = () => {
    if (editing) {
      setEditing(false);
      setStep("review");
    } else {
      setStep(steps[steps.indexOf(step) - 1]);
    }
  };

  const edit = (target: EditableStep) => {
    setEditing(true);
    setStep(target);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      finish();
      return;
    }
    if (event.key !== "Tab") return;
    const tabbable = [...event.currentTarget.querySelectorAll<HTMLElement>(
      "button:not([disabled]), summary, input:not([type=radio]), input[type=radio]:checked",
    )].filter((item) => !item.closest("details:not([open])") || item.tagName === "SUMMARY");
    const first = tabbable[0];
    const last = tabbable.at(-1);
    if (event.shiftKey && (event.target === first || event.target === heading.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return createPortal(
    <dialog
      ref={dialog}
      className="snpl-onboard"
      data-step={step}
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      onKeyDown={handleKeyDown}
      onCancel={(event) => { event.preventDefault(); finish(); }}
    >
      <div className="snpl-onboard-shell">
        <header className="snpl-onboard-top">
          {step !== "welcome" && step !== "ready" ? (
            <button type="button" className="snpl-onboard-icon-button" aria-label="Back" onClick={back}><ArrowLeft size={18} /></button>
          ) : <span aria-hidden="true" />}
          <div className="snpl-onboard-top-center">
            {(hasProgress || step === "ready") ? (
              <div className="snpl-onboard-progress" role="progressbar" aria-label="Onboarding progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={progress} aria-valuetext={`Step ${progress} of 4`}>
                <span><i style={{ width: `${progress * 25}%` }} /></span>
                <small aria-hidden="true">{progress}/4</small>
              </div>
            ) : <span className="snpl-onboard-brand">{step === "overview" ? "How it works" : "SNPL PORT"}</span>}
          </div>
          <button type="button" className="snpl-onboard-icon-button" aria-label="Close tour" onClick={() => step === "ready" ? finish({ layout }) : finish()}><X size={18} /></button>
        </header>

        <div className="snpl-onboard-scroll" ref={body}>
          <div key={step} className="snpl-onboard-panel">
            {step === "welcome" && <WelcomeArt />}
            {step === "ready" && <span className="snpl-onboard-success" aria-hidden="true"><Check size={28} /></span>}
            <div className="snpl-onboard-heading">
              {step === "welcome" && <span className="snpl-onboard-kicker">Projects · Events · Jobs · Groups</span>}
              <h2 id={`${id}-title`} tabIndex={-1} ref={heading}>{title}</h2>
              <p id={`${id}-description`}>{description}</p>
            </div>

            {step === "overview" && <div className="snpl-onboard-stack">
              {destinations.map(({ key, label, icon: Icon, description: detail }) => (
                <div className="snpl-onboard-row" key={key}>
                  <span className="snpl-onboard-icon" aria-hidden="true"><Icon size={17} /></span>
                  <div><strong>{label}</strong><small>{detail}</small></div>
                </div>
              ))}
              <p className="snpl-onboard-note"><Search size={15} aria-hidden="true" /> Use the header search to find projects and events. Sign in to publish, comment, or save projects.</p>
              <details className="snpl-onboard-details">
                <summary>How Groups work</summary>
                <p>Set a shared target for a tool, or ask an owner to join an existing group. Approved members can try contributions through a Paystack test checkout. No real money moves, and SNPL PORT doesn’t buy subscriptions or pay suppliers.</p>
              </details>
            </div>}

            {step === "interests" && <fieldset className="snpl-onboard-stack">
              <legend className="snpl-onboard-sr">Your interests</legend>
              {destinations.map((option) => <OptionRow key={option.key} option={option} kind="checkbox" group={`${id}-interests`} checked={interests.includes(option.key)} choose={() => setInterests((current) => current.includes(option.key) ? current.filter((key) => key !== option.key) : [...current, option.key])} />)}
              {interests.length > 0 && <p className="snpl-onboard-note" role="status"><Compass size={15} aria-hidden="true" /> Suggested start: {destinations.find(({ key }) => key === interests[0])?.label}. You can change it next.</p>}
            </fieldset>}

            {step === "start" && <fieldset className="snpl-onboard-stack">
              <legend className="snpl-onboard-sr">Starting page</legend>
              {destinations.map((option) => <OptionRow key={option.key} option={option} kind="radio" group={`${id}-start`} checked={destination.key === option.key} choose={() => setChosenDestination(option.key)} />)}
            </fieldset>}

            {step === "layout" && <fieldset className="snpl-onboard-layouts">
              <legend className="snpl-onboard-sr">Project layout</legend>
              {(["grid", "current"] as const).map((value) => {
                const Icon = value === "grid" ? LayoutGrid : List;
                return <label key={value} className="snpl-onboard-choice snpl-onboard-layout" data-selected={layout === value}>
                  <input name={`${id}-layout`} type="radio" checked={layout === value} onChange={() => setLayout(value)} />
                  <LayoutPreview layout={value} />
                  <span><Icon size={17} aria-hidden="true" /> <strong>{value === "grid" ? "Grid" : "List"}</strong></span>
                  <span className="snpl-onboard-indicator snpl-onboard-indicator--radio" aria-hidden="true">{layout === value ? <Check size={13} /> : null}</span>
                </label>;
              })}
            </fieldset>}

            {step === "review" && <div className="snpl-onboard-stack snpl-onboard-review">
              <section>
                <div><h3>Interests</h3><button type="button" aria-label="Edit interests" onClick={() => edit("interests")}>Edit</button></div>
                {selected.length ? <ul aria-label="Selected interests">{selected.map(({ key, icon: Icon, label }) => <li key={key}><Icon size={14} aria-hidden="true" /> {label}</li>)}</ul> : <p>No interests selected</p>}
              </section>
              <section>
                <div><h3>Starting page</h3><button type="button" aria-label="Edit starting page" onClick={() => edit("start")}>Edit</button></div>
                <p><DestinationIcon size={16} aria-hidden="true" /> {destination.label}</p>
              </section>
              <section>
                <div><h3>Project view</h3><button type="button" aria-label="Edit project view" onClick={() => edit("layout")}>Edit</button></div>
                <p>{layout === "grid" ? "Grid" : "List"}</p>
              </section>
            </div>}

            {step === "ready" && <ul className="snpl-onboard-stack snpl-onboard-checklist" aria-label="Your first steps">
              <li><span aria-hidden="true"><Check size={15} /></span><div><strong>Starting page: {destination.label}</strong><small>{destination.description}</small></div></li>
              <li><span aria-hidden="true"><Check size={15} /></span><div><strong>Project view: {layout === "grid" ? "Grid" : "List"}</strong><small>Switch views anytime on the Feed.</small></div></li>
              <li><span aria-hidden="true"><ArrowRight size={15} /></span><div><strong>{user ? "Share your work" : "Explore at your own pace"}</strong><small>{thanks}</small></div></li>
            </ul>}
          </div>
        </div>

        <footer className="snpl-onboard-actions" data-welcome={step === "welcome"}>
          <button type="button" className="snpl-onboard-primary" onClick={step === "ready" ? () => finish({ layout, destination: destination.route }) : next}>
            {step === "welcome" ? "Get started" : step === "ready" ? `Open ${destination.label}` : step === "review" ? "Confirm plan" : editing ? "Save and review" : "Continue"}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
          <button type="button" className="snpl-onboard-secondary" onClick={() => step === "ready" ? finish({ layout }) : finish()}>
            {step === "ready" ? "Keep browsing here" : "Skip intro"}
          </button>
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}
