import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import UnlockGate from './components/UnlockGate.tsx';
import ApprovalDialog from './components/ApprovalDialog.tsx';
import YouTubePlayer from './components/YouTubePlayer.tsx';
import { authFetch, installAuthFetch } from './security/session.ts';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

// Prevent third-party browser extension script errors from surfacing as app crashes
if (typeof window !== 'undefined') {
  const extPattern = /(chrome|moz|safari)-extension:\/\//;
  const isExtensionOrigin = (filename?: string, err?: unknown): boolean => {
    if (filename && extPattern.test(filename)) return true;
    const stack =
      err && typeof err === 'object' && 'stack' in err
        ? String((err as { stack?: unknown }).stack || '')
        : '';
    return extPattern.test(stack);
  };

  window.addEventListener(
    'error',
    (event) => {
      if (isExtensionOrigin(event.filename, event.error)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  window.addEventListener(
    'unhandledrejection',
    (event) => {
      if (isExtensionOrigin(undefined, event.reason)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err?.message || 'Unexpected error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('ZARA UI boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#090B10] px-6 text-center text-slate-100">
          <h1 className="font-display text-xl font-semibold text-cyan-300">ZARA Workspace</h1>
          <p className="mt-2 max-w-md text-sm text-slate-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="mt-5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Reload Workspace View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

installAuthFetch();

// Reload open preview tabs automatically once when the server restarts with a new build
if (typeof window !== 'undefined') {
  let activeBootId = '';
  let lastCheckedAt = 0;

  const checkServerVersion = async () => {
    const now = Date.now();
    if (now - lastCheckedAt < 15_000) return;
    lastCheckedAt = now;
    try {
      const resp = await authFetch('/api/version', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as { bootId?: string };
      if (!data?.bootId) return;
      if (!activeBootId) {
        activeBootId = data.bootId;
      } else if (activeBootId !== data.bootId) {
        window.location.reload();
      }
    } catch {
      // Ignore transient network errors during server restarts
    }
  };

  void checkServerVersion();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkServerVersion();
    }
  });
  window.addEventListener('focus', () => {
    void checkServerVersion();
  });
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <UnlockGate>
      <App />
      <ApprovalDialog />
      <YouTubePlayer />
    </UnlockGate>
  </AppErrorBoundary>,
);
