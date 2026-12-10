import { StrictMode, Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { APP_VERSION, isVersionNewer } from './version';

const APP_VERSION_KEY = 'app_version';
const VERSION_QUERY_KEY = 'app_version';

async function clearBrowserCaches(): Promise<void> {
  if (!('caches' in window)) return;
  const keys = await caches.keys();
  await Promise.all(keys.map((key) => caches.delete(key)));
}

async function checkAppVersion(): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`/version.json?check=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = response.ok ? await response.json() as { version?: unknown } : null;
    const latestVersion = typeof data?.version === 'string' && data.version.startsWith('v') ? data.version : null;
    const currentUrl = new URL(window.location.href);
    const versionRedirect = currentUrl.searchParams.get(VERSION_QUERY_KEY);

    if (latestVersion && isVersionNewer(latestVersion, APP_VERSION) && versionRedirect !== latestVersion) {
      try {
        await clearBrowserCaches();
      } catch (error) {
        console.warn('No se pudieron limpiar todas las cachés del navegador', error);
      }
      currentUrl.searchParams.set(VERSION_QUERY_KEY, latestVersion);
      window.location.replace(currentUrl.toString());
      return false;
    }

    if (versionRedirect === APP_VERSION) {
      currentUrl.searchParams.delete(VERSION_QUERY_KEY);
      window.history.replaceState({}, document.title, currentUrl.toString());
    }

    const storedVersion = localStorage.getItem(APP_VERSION_KEY);
    if (storedVersion !== APP_VERSION) {
      localStorage.setItem(APP_VERSION_KEY, APP_VERSION);
      try {
        await clearBrowserCaches();
      } catch (error) {
        console.warn('No se pudieron limpiar todas las cachés del navegador', error);
      }
    }
  } catch (error) {
    console.warn('No se pudo consultar la versión publicada', error);
  } finally {
    window.clearTimeout(timeoutId);
  }

  return true;
}

interface EBState { hasError: boolean; message: string }

class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: unknown): EBState {
    return { hasError: true, message: err instanceof Error ? err.message : String(err) };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16, backgroundColor: '#F8FAFC', fontFamily: 'sans-serif' }}>
          <p style={{ fontSize: 18, fontWeight: 600, color: '#0F172A' }}>Se ha producido un error inesperado</p>
          <p style={{ fontSize: 13, color: '#64748B', maxWidth: 400, textAlign: 'center' }}>{this.state.message}</p>
          <button
            onClick={() => { this.setState({ hasError: false, message: '' }); window.location.reload(); }}
            style={{ padding: '8px 20px', borderRadius: 8, backgroundColor: '#0369A1', color: '#FFFFFF', border: 'none', cursor: 'pointer', fontSize: 14 }}
          >
            Recargar pagina
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

checkAppVersion().then((shouldRender) => {
  if (!shouldRender) return;

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
});
