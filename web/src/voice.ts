// Dictado: graba con el micrófono y lo transcribe el propio servidor (faster-whisper), sin servicios externos.
// Es uno solo para toda la app y recuerda para qué sesión es: si te vas a otro chat o a otra pantalla mientras
// grabas o transcribe, sigue y el texto acaba en el borrador de la sesión donde lo empezaste.
import { ruta } from './servidor';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from './store';
import { appendDraft } from './drafts';

type Phase = 'idle' | 'rec' | 'busy';
type State = { phase: Phase; key: string | null; since: number };
let st: State = { phase: 'idle', key: null, since: 0 };
const ls = new Set<() => void>();
const set = (p: Partial<State>) => { st = { ...st, ...p }; ls.forEach((l) => l()); };
const useDict = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => st);

let available: boolean | null = null;
let rec: MediaRecorder | null = null;
let cancelled = false;

async function start(key: string) {
  if (st.phase === 'rec') return;
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast('Sin permiso para usar el micrófono', 'err'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  cancelled = false;
  r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  r.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    rec = null;
    if (cancelled || !chunks.length) { set({ phase: 'idle', key: null }); return; }
    set({ phase: 'busy', since: Date.now() });
    const blob = new Blob(chunks, { type: r.mimeType || mime || 'audio/webm' });
    try {
      const res = await fetch(ruta('/api/voz'), { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Error');
      if (j.text) appendDraft(key, j.text); else toast('No se ha entendido nada', 'err');
    } catch (e: any) { toast(`No se pudo transcribir: ${e.message}`, 'err'); }
    set({ phase: 'idle', key: null });
  };
  rec = r;
  r.start();
  set({ phase: 'rec', key, since: Date.now() });
}
const stop = () => { if (rec?.state === 'recording') rec.stop(); };
const cancel = () => { cancelled = true; stop(); };

/** Estado del dictado visto desde el composer de `key`. `elsewhere`: graba o transcribe para otra sesión. */
export function useDictation(key: string) {
  const d = useDict();
  const [ok, setOk] = useState(available);
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (available !== null || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { if (available === null) setOk(false); return; }
    fetch(ruta('/api/voz')).then((r) => r.json()).then((r) => { available = !!r.ok; setOk(available); }).catch(() => setOk(false));
  }, []);
  useEffect(() => {
    if (d.phase !== 'rec') return;
    const tick = () => setSecs(Math.floor((Date.now() - d.since) / 1000));
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [d.phase, d.since]);
  const mine = d.key === key;
  return {
    ok, secs,
    phase: mine ? d.phase : 'idle' as Phase,
    elsewhere: !mine && d.phase !== 'idle' ? d.phase : null,
    start: () => start(key), stop, cancel,
  };
}
