import { useEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, BookOpen, Bug, ChevronDown, CircleHelp, Lightbulb, Mail, MessageSquareHeart,
} from "lucide-react";
import { Link } from "react-router-dom";
import { AppearanceToggle } from "./AppearanceToggle.tsx";
import { SupportChat } from "./SupportChat.tsx";

const SUPPORT_EMAIL = "jezvestptyltd@gmail.com";
const supportMailto = (subject?: string, body?: string) =>
  `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}${body ? `&body=${encodeURIComponent(body)}` : ""}`;

const supportActions = [
  {
    title: "Request a feature",
    description: "Tell us what you’d like to do and how it would help.",
    icon: Lightbulb,
    href: supportMailto("SNPL PORT feature request", "What would you like to do?\n\nHow would it help?"),
  },
  {
    title: "Report a bug",
    description: "Share what happened, what you expected, and how to reproduce it.",
    icon: Bug,
    href: supportMailto("SNPL PORT bug report", "Page or feature:\n\nWhat happened?\n\nWhat did you expect?\n\nSteps to reproduce:\n\nDevice and browser:"),
  },
  {
    title: "Leave a review",
    description: "Tell us what works for you and what could be better.",
    icon: MessageSquareHeart,
    href: supportMailto("SNPL PORT review", "What worked well?\n\nWhat could be better?"),
  },
  {
    title: "Contact",
    description: SUPPORT_EMAIL,
    icon: Mail,
    href: supportMailto(),
  },
];

const faqs: { question: string; answer: ReactNode }[] = [
  {
    question: "What is SNPL PORT?",
    answer: "SNPL PORT is a community for sharing projects and portfolios, finding events, and connecting through groups.",
  },
  {
    question: "Can I browse without an account?",
    answer: "Yes. Choose Browse as a guest on the sign-in page to explore public projects, events and Tech Jobs. Sign in to post or save projects.",
  },
  {
    question: "Can I take the welcome tour again?",
    answer: <>Yes. <Link to="/?tour=1">Replay the welcome tour</Link>. If you’re signed out, sign in or choose Browse as a guest to start.</>,
  },
  {
    question: "How do I share my project?",
    answer: "Sign in, open the Feed, and select the plus button. Add your project’s name, description and portfolio link, then submit it.",
  },
  {
    question: "Where can I find my saved projects?",
    answer: "When you’re signed in, use the bookmark button on a project card. Open Saved projects from the Feed to see your list.",
  },
  {
    question: "How do I apply for a job?",
    answer: <>Open <Link to="/tech-jobs">Tech Jobs</Link> and select View on Jobicy on a listing. Check its hiring region and requirements before applying. SNPL PORT does not collect applications.</>,
  },
  {
    question: "How do I reset my password?",
    answer: "Select Forgot password on the sign-in page and use the email linked to your account. Follow the reset instructions in your inbox.",
  },
];

function HelpLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · SNPL PORT`;
    heading.current?.focus({ preventScroll: true });
    return () => { document.title = previous; };
  }, [title]);

  return (
    <main className="snpl-help-page" aria-labelledby="snpl-help-heading">
      <div className="snpl-help-topbar">
        <Link to="/" className="snpl-help-back"><ArrowLeft size={16} aria-hidden="true" /> Back to SNPL PORT</Link>
        <AppearanceToggle />
      </div>
      <header className="snpl-help-heading">
        <p>Help centre</p>
        <h1 id="snpl-help-heading" tabIndex={-1} ref={heading}>{title}</h1>
        <p>{description}</p>
      </header>
      {children}
    </main>
  );
}

export function SupportPage() {
  return (
    <HelpLayout title="Support" description="Get help with SNPL PORT or tell us how we can improve it.">
      <SupportChat />
      <ul className="snpl-help-list" aria-label="Support options">
        <li>
          <Link className="snpl-help-row" to="/faq">
            <span className="snpl-help-icon"><CircleHelp size={19} aria-hidden="true" /></span>
            <span className="snpl-help-copy"><strong>FAQs</strong><span>Find answers about accounts, projects and more.</span></span>
            <ArrowRight size={17} className="snpl-help-arrow" aria-hidden="true" />
          </Link>
        </li>
        <li>
          <Link className="snpl-help-row" to="/support/blog">
            <span className="snpl-help-icon"><BookOpen size={19} aria-hidden="true" /></span>
            <span className="snpl-help-copy"><strong>Blog</strong><span>Read guides and updates about SNPL PORT.</span></span>
            <ArrowRight size={17} className="snpl-help-arrow" aria-hidden="true" />
          </Link>
        </li>
        {supportActions.map(({ title, description, icon: Icon, href }) => (
          <li key={title}>
            <a className="snpl-help-row" href={href}>
              <span className="snpl-help-icon"><Icon size={19} aria-hidden="true" /></span>
              <span className="snpl-help-copy"><strong>{title}</strong><span>{description}</span></span>
              <ArrowRight size={17} className="snpl-help-arrow" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      <p className="snpl-help-note">Feedback and contact links open your email app. Please don’t include passwords or verification codes.</p>
    </HelpLayout>
  );
}

export function FaqPage() {
  return (
    <HelpLayout title="FAQs" description="Quick answers to common questions about using SNPL PORT.">
      <div className="snpl-help-list">
        {faqs.map(({ question, answer }) => (
          <details className="snpl-help-question" key={question}>
            <summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
      <p className="snpl-help-note">Still need help? <Link to="/support">Go to Support</Link>.</p>
    </HelpLayout>
  );
}


export function BlogPage() {
  return (
    <HelpLayout title="Blog" description="Guides and updates from SNPL PORT.">
      <article className="snpl-help-list snpl-blog-post" aria-labelledby="snpl-start-guide">
        <p className="snpl-blog-label">Getting started</p>
        <h2 id="snpl-start-guide">Make the most of SNPL PORT</h2>
        <p>You can browse public projects and events as a guest. When you’re ready to share your work or keep track of projects you like, sign in.</p>
        <ol>
          <li><strong>Share a project.</strong> Open the Feed, select the plus button, and add a name, a short description and your portfolio link.</li>
          <li><strong>Find something new.</strong> Use Search on the Feed to look for projects. Switch to Events to see what’s coming up.</li>
          <li><strong>Bookmark a project.</strong> Tap the bookmark on a project card. Open Saved projects from the Feed to revisit it later.</li>
        </ol>
      </article>
      <p className="snpl-help-note"><Link to="/support">Back to Support</Link></p>
    </HelpLayout>
  );
}
