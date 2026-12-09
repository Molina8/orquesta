// Activar o desactivar las notificaciones push en este dispositivo.
import { api, toast } from './store';

const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

export type PushState = 'on' | 'off' | 'unsupported' | 'needs-install' | 'denied';
export async function pushState(): Promise<PushState> {
  if (isIOS() && !standalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || location.protocol !== 'https:') return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Sin permiso para notificaciones: actívalo en los ajustes del navegador', 'err'); return false; }
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>('/api/push/key');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  const label = isIOS() ? 'iPhone' : /Windows/.test(navigator.userAgent) ? 'Windows' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Navegador';
  await api('/api/push/subscribe', { body: { sub: sub.toJSON(), label } });
  await api('/api/push/test', { body: {} });
  return true;
}
export async function disablePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await api('/api/push/unsubscribe', { body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
}
