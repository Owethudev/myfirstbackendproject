import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { ArrowLeft, CircleAlert, Compass, Search, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import "./page-states.css";

type StateNoticeProps = {
  title: string;
  message: string;
  variant?: "empty" | "search" | "error" | "missing";
  icon?: LucideIcon;
  heading?: "h1" | "h2";
  headingRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
};

const stateIcons = {
  empty: Compass,
  search: Search,
  error: CircleAlert,
  missing: Compass,
};

export function StateNotice({
  title, message, variant = "empty", icon, heading: Heading = "h2", headingRef, children,
}: StateNoticeProps) {
  const Icon = icon ?? stateIcons[variant];

  return (
    <div className={`snpl-state snpl-state--${variant}`}>
      <span className="snpl-state-icon" aria-hidden="true"><Icon size={22} /></span>
      <div className="snpl-state-copy" role={variant === "error" ? "alert" : undefined}>
        <Heading ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</Heading>
        <p>{message}</p>
      </div>
      {children ? <div className="snpl-state-actions">{children}</div> : null}
    </div>
  );
}

export function StateSkeleton({
  label, layout = "page", count = 1, cardHeight,
}: { label: string; layout?: "grid" | "list" | "groups" | "page"; count?: 1 | 2 | 3; cardHeight?: "roomy" | "compact" }) {
  return (
    <div className="snpl-loading" role="status">
      <p className="snpl-loading-label">{label}</p>
      <div className={`snpl-skeleton snpl-skeleton--${layout}${cardHeight ? ` snpl-skeleton--${cardHeight}` : ""}`} aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div className="snpl-skeleton-card" key={index}>
            <div className="snpl-skeleton-heading">
              <span className="snpl-skeleton-bar snpl-skeleton-short" />
              <span className="snpl-skeleton-bar snpl-skeleton-title" />
            </div>
            <div className="snpl-skeleton-body">
              <span className="snpl-skeleton-bar" />
              <span className="snpl-skeleton-bar snpl-skeleton-medium" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PageLoading({ label = "Loading page…" }: { label?: string }) {
  return (
    <main className="group-page-shell">
      <div className="group-discovery-content">
        <StateSkeleton label={label} />
      </div>
    </main>
  );
}

export function PageError({
  title = "Page unavailable", message = "This page couldn’t load. Please try again.", onRetry,
}: { title?: string; message?: string; onRetry?: () => void }) {
  return (
    <main className="group-page-shell">
      <div className="group-discovery-content">
        <StateNotice variant="error" title={title} message={message} heading="h1">
          {onRetry ? <button className="group-filter-button" type="button" onClick={onRetry}>Try again</button> : null}
        </StateNotice>
      </div>
    </main>
  );
}

export function NotFoundPage({ onBrowseFeed }: { onBrowseFeed?: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const previous = document.title;
    document.title = "Page not found · SNPL PORT";
    heading.current?.focus();
    return () => { document.title = previous; };
  }, []);

  return (
    <main className="group-page-shell">
      <div className="group-discovery-content snpl-missing-page">
        <p className="group-form-eyebrow">SNPL PORT · 404</p>
        <StateNotice
          title="Page not found"
          message="This link may have changed, or the page may no longer be available."
          variant="missing"
          heading="h1"
          headingRef={heading}
        >
          <Link className="group-filter-button snpl-state-link" to="/" onClick={onBrowseFeed}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to the feed
          </Link>
        </StateNotice>
      </div>
    </main>
  );
}
