import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './components/App';
import { applyTheme, connect } from './store';
import { instalarEnlaces } from './enlaces';

applyTheme();
connect();
instalarEnlaces();
// iOS 26, app de la pantalla de inicio: el visor mide menos que la pantalla (le resta las zonas seguras)
// y deja un hueco abajo. Forzamos el alto real de la pantalla y márgenes mínimos arriba y abajo.
if ((navigator as any).standalone) {
  const r = document.documentElement; r.classList.add('ios-app');
  const fijar = () => { const vertical = window.matchMedia('(orientation: portrait)').matches;
    r.style.setProperty('--app-h', (vertical ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)) + 'px'); };
  fijar(); window.addEventListener('resize', fijar); window.addEventListener('orientationchange', () => setTimeout(fijar, 300));
}
createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
