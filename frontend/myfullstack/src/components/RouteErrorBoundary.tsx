import { Component, type ReactNode } from "react";
import { PageError } from "./PageStates.tsx";

export class RouteErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;

    return (
      <PageError
        title="This page couldn’t load"
        message="Something interrupted the page. Reload to try again."
        onRetry={() => window.location.reload()}
      />
    );
  }
}
