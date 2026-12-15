import * as Sentry from "@sentry/browser";
import { Component, ErrorInfo, ReactNode } from "react";
import { withTranslation, WithTranslation } from "react-i18next";

import { useCurrentLocation } from "@/lib/router/location";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /** Reset a failed page when its route changes, retaining the surrounding shell. */
  resetKey?: string;
}

interface State {
  hasError: boolean;
}

class ErrorBoundary extends Component<Props & WithTranslation, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(_: Error): State {
    // Update state so the next render will show the fallback UI.
    return { hasError: true };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
    Sentry.captureException(error, {
      extra: {
        errorInfo,
      },
    });
  }

  public componentDidUpdate(previousProps: Props & WithTranslation) {
    if (this.state.hasError && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  public render() {
    const { t } = this.props;
    if (this.state.hasError) {
      // You can render any custom fallback UI
      return this.props.fallback || <h1>{t("error_boundary_message")}</h1>;
    }

    return this.props.children;
  }
}

const TranslatedErrorBoundary = withTranslation()(ErrorBoundary);

/** Recover a failed routed page while keeping its shell and navigation mounted. */
export function RouteErrorBoundary(props: Omit<Props, "resetKey">) {
  const { href } = useCurrentLocation();
  return <TranslatedErrorBoundary {...props} resetKey={href} />;
}

export default TranslatedErrorBoundary;
