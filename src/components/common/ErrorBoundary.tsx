import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  inline?: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering fault.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[CIVIL ENGINEER PRO ErrorBoundary]', error, info);
  }

  render() {
    if (this.state.hasError) {
      const containerClass = this.props.inline
        ? 'flex h-full items-center justify-center p-6 text-[var(--cep-text)]'
        : 'flex min-h-screen items-center justify-center bg-[var(--cep-canvas)] p-6 text-[var(--cep-text)]';

      return (
        <div className={containerClass}>
          <div className="w-full max-w-lg border border-[var(--cep-err)] bg-[var(--cep-surface)] p-5 rounded-[6px]">
            <div className="flex items-center gap-2 text-[var(--cep-err)] mb-2">
              <AlertTriangle className="h-5 w-5" />
              <h1 className="text-[16px] font-semibold">
                {this.props.inline ? 'Workspace Module Unavailable' : 'Application Fault Isolated'}
              </h1>
            </div>
            <p className="text-[13px] text-[var(--cep-text-secondary)] mb-3">
              {this.props.inline
                ? 'This module could not be loaded (for example, while offline before its bundle was cached). Your local IndexedDB records remain safe and accessible.'
                : 'A component error occurred. Your local IndexedDB project records remain preserved.'}
            </p>
            <pre className="font-mono-tech text-[11px] bg-[var(--cep-canvas)] border border-[var(--cep-border)] p-3 rounded-[4px] overflow-x-auto text-[var(--cep-err)] mb-4">
              {this.state.message}
            </pre>
            <div className="flex items-center gap-2">
              {this.props.inline ? (
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '' })}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--cep-exec)] text-white text-[12px] font-medium cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Module
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--cep-exec)] text-white text-[12px] font-medium cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reload Workbench
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
