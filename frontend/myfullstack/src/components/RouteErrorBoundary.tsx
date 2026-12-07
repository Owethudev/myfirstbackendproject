import { Component, type ReactNode } from "react";
import { PageError } from "./PageStates.tsx";

export class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <PageError
        title="This page couldn’t load"
        message="Something interrupted the page. Reload to try again."
        onRetry={() => window.location.reload()}
      />
    );
  }
}
