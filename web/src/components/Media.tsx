// Miniaturas y visor a pantalla completa (zoom, deslizar entre imágenes, vídeo, PDF).
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Icon } from '../icons';
import { IMG_RE, VIDEO_RE, base } from '../util';
import { descargar, prepararDescarga, urlDescarga } from '../descargar';

type V = { urls: string[]; names: string[]; i: number } | null;
let viewer: V = null;
const ls = new Set<() => void>();
export const openViewer = (urls: string[], i = 0, names?: string[]) => { viewer = { urls, names: names || urls, i }; ls.forEach((l) => l()); };
const closeViewer = () => { viewer = null; ls.forEach((l) => l()); };

const nameOf = (url: string, name?: string) => base(decodeURIComponent(name || url.split('p=')[1] || url));
const isImg = (u: string, n?: string) => IMG_RE.test(n || decodeURIComponent(u)) || u.startsWith('blob:') || u.startsWith('data:image');
const isVideo = (u: string, n?: string) => VIDEO_RE.test(n || decodeURIComponent(u));

export function Thumbs({ urls, names, style, tall, onRemove, small }: { urls: string[]; names?: string[]; style?: CSSProperties; tall?: boolean; onRemove?: (i: number) => void; small?: boolean }) {
  return (
    <div className={'thumbs' + (small ? ' small' : '')} style={style}>
      {urls.map((u, i) => {
        const n = names?.[i];
        return (
          <div key={u + i} className="thumb" style={tall && !small ? { width: 108, height: 150 } : undefined}>
            <button style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center' }} onClick={() => openViewer(urls, i, names)} aria-label={`Ver ${nameOf(u, n)}`}>
              {isImg(u, n) ? <img src={u} alt="" loading="lazy" /> : isVideo(u, n) ? <video src={u} muted preload="metadata" /> : (
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--t2)', padding: 6 }}>
                  <Icon n="file" size={20} /><span style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nameOf(u, n)}</span>
                </span>
              )}
            </button>
            {onRemove && <button className="x" onClick={() => onRemove(i)} aria-label="Quitar"><Icon n="x" /></button>}
          </div>
        );
      })}
    </div>
  );
}

export function Viewer() {
  const v = useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => viewer);
  const [zoom, setZoom] = useState(false);
  const touch = useRef<number | null>(null);
  useEffect(() => { setZoom(false); }, [v?.i]);
  useEffect(() => { if (v) prepararDescarga(v.urls[v.i], nameOf(v.urls[v.i], v.names[v.i])); }, [v]);
  useEffect(() => {
    if (!v) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeViewer();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [v]);
  if (!v) return null;
  const step = (d: number) => { if (viewer && viewer.urls.length > 1) openViewer(viewer.urls, (viewer.i + d + viewer.urls.length) % viewer.urls.length, viewer.names); };
  const u = v.urls[v.i], n = v.names[v.i];
  const pdf = /\.pdf$/i.test(n || decodeURIComponent(u));
  return (
    <div className="viewer" role="dialog" aria-label="Visor"
      onTouchStart={(e) => { touch.current = e.touches.length === 1 && !zoom ? e.touches[0].clientX : null; }}
      onTouchEnd={(e) => { if (touch.current === null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1); touch.current = null; }}>
      <div className="vh">
        <button onClick={closeViewer} aria-label="Cerrar"><Icon n="x" /></button>
        <span className="n">{nameOf(u, n)}{v.urls.length > 1 ? ` · ${v.i + 1} de ${v.urls.length}` : ''}</span>
        <a href={urlDescarga(u)} download={nameOf(u, n)} onClick={(e) => descargar(e, u, nameOf(u, n))} aria-label="Descargar"><Icon n="download" /></a>
      </div>
      <div className="vb" onClick={(e) => { if (e.target === e.currentTarget) closeViewer(); }}>
        {isImg(u, n) ? <img src={u} alt="" className={zoom ? 'zoom' : ''} onClick={() => setZoom(!zoom)} />
          : isVideo(u, n) ? <video src={u} controls autoPlay playsInline />
          : pdf ? <iframe src={u} title="PDF" />
          : /\.(mp3|wav|m4a|ogg)$/i.test(n || u) ? <audio src={u} controls autoPlay />
          : <a className="btn" href={u} target="_blank" rel="noreferrer">Abrir {nameOf(u, n)}</a>}
      </div>
      {v.urls.length > 1 && <>
        <button className="nav l" onClick={() => step(-1)} aria-label="Anterior"><Icon n="left" /></button>
        <button className="nav r" onClick={() => step(1)} aria-label="Siguiente"><Icon n="right" /></button>
      </>}
    </div>
  );
}
