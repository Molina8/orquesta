// El micro del dictado. iOS no guarda el permiso en las apps de la pantalla de inicio: cada getUserMedia vuelve
// a preguntar. Así que se queda abierto un rato tras dictar (para poder dictar otra vez sin permiso), pero iOS
// enseña el icono de micro activo mientras siga abierto, aunque esté silenciado: se suelta al enviar el mensaje,
// al minuto sin usarlo o al salir de la app.
let abierto: MediaStream | null = null;
let soltar: ReturnType<typeof setTimeout> | undefined;
let enUso = false;

const cerrarMicro = () => { clearTimeout(soltar); abierto?.getTracks().forEach((t) => t.stop()); abierto = null; };
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden && !enUso) cerrarMicro(); });

export async function micro(): Promise<MediaStream> {
  clearTimeout(soltar);
  if (abierto && abierto.getAudioTracks().some((t) => t.readyState === 'live')) { abierto.getAudioTracks().forEach((t) => (t.enabled = true)); return abierto; }
  abierto = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  return abierto;
}
/** Mientras se graba, nada lo suelta. */
export const grabando = (si: boolean) => { enUso = si; };
/** Tras dictar: silenciado y, si no se vuelve a usar en un minuto, se suelta. */
export const enReposo = () => { abierto?.getAudioTracks().forEach((t) => (t.enabled = false)); clearTimeout(soltar); soltar = setTimeout(cerrarMicro, 60_000); };
/** Al enviar un mensaje: apaga el micro del todo (salvo que se esté grabando). */
export const soltarMicro = () => { if (!enUso) cerrarMicro(); };
