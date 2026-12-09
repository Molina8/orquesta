// Notificaciones push (Web Push con VAPID) para el iPhone y los navegadores donde las actives.
// Solo se avisa si no estás mirando esa sesión en ese momento en ningún dispositivo.
import webpush from 'web-push';
import { CFG, saveCfg } from './config.ts';
import { db } from './db.ts';

db.exec(`CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, label TEXT, created_at INTEGER NOT NULL)`);

if (!CFG.vapid) saveCfg({ vapid: webpush.generateVAPIDKeys() });
// Asunto genérico: no identifica a nadie y Apple lo acepta (no admite localhost).
webpush.setVapidDetails('mailto:orquesta@users.noreply.github.com', CFG.vapid.publicKey, CFG.vapid.privateKey);

export const vapidPublic = () => CFG.vapid.publicKey as string;

export function subscribe(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string) {
  if (!sub?.endpoint?.startsWith('https://') || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Suscripción no válida');
  db.prepare('INSERT OR REPLACE INTO push_subs (endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, label.slice(0, 80), Date.now());
}
export function unsubscribe(endpoint: string) { db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint); }
export const subscriptionCount = () => (db.prepare('SELECT COUNT(*) AS n FROM push_subs').get() as { n: number }).n;

export type PushMsg = { title: string; body: string; url?: string; tag?: string };
const recent = new Map<string, number>();
export async function push(m: PushMsg) {
  // No repetir el mismo aviso en menos de 20 s.
  const key = `${m.tag}|${m.body}`;
  if (Date.now() - (recent.get(key) || 0) < 20000) return;
  recent.set(key, Date.now());
  const subs = db.prepare('SELECT * FROM push_subs').all() as { endpoint: string; p256dh: string; auth: string }[];
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(m), { TTL: 3600, urgency: 'high', timeout: 8000, topic: m.tag?.replace(/[^\w-]/g, '').slice(0, 32) || undefined });
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) unsubscribe(s.endpoint); // suscripción caducada
      else console.error('push', e.statusCode || '', e.body || e.message);
    }
  }));
}
