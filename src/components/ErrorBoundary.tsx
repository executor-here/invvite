import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected studio error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Invvite ErrorBoundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh w-full items-center justify-center bg-[var(--bg)] p-6 text-[var(--text)]">
          <div className="max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
            <h1 className="font-display text-xl text-[var(--text)]">Something went wrong</h1>
            <p className="mt-2 text-sm text-[var(--text-2)]">
              The studio hit an unexpected error. Reload to restore your workspace.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center rounded-xl bg-[var(--text)] px-4 py-2 text-sm font-medium text-[var(--bg)] transition-opacity hover:opacity-90"
            >
              Reload studio
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
