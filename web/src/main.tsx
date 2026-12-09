import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './components/App';
import { applyTheme, connect } from './store';

applyTheme();
connect();
createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
