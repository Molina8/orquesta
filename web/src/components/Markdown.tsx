// Texto de Claude: markdown completo; las rutas se pueden tocar y las imágenes mencionadas salen en miniatura.
// Se pinta por bloques (párrafos, listas, tablas…): cada uno se guarda ya convertido y React no vuelve a tocar los
// que no cambian. Mientras se escribe, solo se rehace el último, y lo que acaba de aparecer se funde.
import { memo, useMemo, useRef } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { IMG_RE, MEDIA_RE, fileUrl } from '../util';
import { Thumbs } from './Media';
import { bloques, cerrarMarkdown, frescos } from '../borrador';

marked.setOptions({ gfm: true, breaks: false });
const PATH_RE = /^(\/|~\/)[^\s`'"<>]+$/;
/** Lo que tarda en fundirse una palabra nueva. */
export const FUNDIDO_MS = 260;

type Pintado = { html: string; media: string[]; largo: number };

type Tramo = { desde: number; hasta: number; retraso: number };
/** `fundir` recibe cuánto texto se ve ya pintado y dice qué tramos se están fundiendo. */
function convertir(text: string, cwd?: string, fundir?: (largo: number) => Tramo[]): Pintado {
  const raw = marked.parse(text, { async: false }) as string;
  const doc = new DOMParser().parseFromString(DOMPurify.sanitize(raw), 'text/html');
  const media: string[] = [];
  for (const c of doc.querySelectorAll('code')) {
    if (c.parentElement?.tagName === 'PRE') continue;
    let p = c.textContent?.trim() || '';
    // Una dirección web escrita como código (`http://localhost:5173`) también se puede pulsar.
    if (/^https?:\/\/[^\s<>"']+$/.test(p) && c.parentElement?.tagName !== 'A') {
      const a = doc.createElement('a'); a.href = p; c.replaceWith(a); a.appendChild(c);
      continue;
    }
    if (!PATH_RE.test(p)) {
      // Rutas relativas a la carpeta del proyecto: src/app.ts, docs/captura.png
      if (cwd && /^[\w.\-]+(\/[\w.\-]+)*\.\w{1,6}$/.test(p) && !/^\d/.test(p)) p = `${cwd}/${p}`;
      else continue;
    }
    c.classList.add('link');
    c.setAttribute('data-path', p);
    if (MEDIA_RE.test(p) && !media.includes(p)) media.push(p);
  }
  for (const a of doc.querySelectorAll('a')) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noreferrer'); }
  const largo = (doc.body.textContent || '').trimEnd().length; // sin los saltos finales, que cambian al crecer
  const tramos = fundir?.(largo);
  if (tramos?.length) envolverFrescos(doc, tramos);
  return { html: doc.body.innerHTML, media, largo };
}

/** Envuelve los tramos de texto recién aparecidos en un <span> que se funde (con retraso negativo si ya iba a medias). */
function envolverFrescos(doc: Document, tramos: Tramo[]) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodos: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodos.push(n as Text);
  let pos = 0;
  for (const nodo of nodos) {
    const ini = pos, fin = pos + nodo.data.length;
    pos = fin;
    if (!nodo.data.trim()) continue; // saltos entre etiquetas: no se ven, y envueltos estorbarían (:last-child)
    // De atrás adelante, para que los cortes no muevan los que faltan.
    for (const f of [...tramos].reverse()) {
      const a = Math.max(f.desde, ini), b = Math.min(f.hasta, fin);
      if (a >= b) continue;
      const trozo = nodo.splitText(a - ini);
      trozo.splitText(b - a);
      const span = doc.createElement('span');
      span.className = 'nuevo';
      span.style.animationDelay = `${Math.round(f.retraso)}ms`;
      trozo.replaceWith(span); span.appendChild(trozo);
    }
  }
}

// Bloques ya convertidos (un mensaje largo no se vuelve a convertir entero cada vez que cambia algo).
const cache = new Map<string, Pintado>();
function convertido(text: string, cwd?: string): Pintado {
  const k = (cwd || '') + '\0' + text;
  let r = cache.get(k);
  if (r) { cache.delete(k); cache.set(k, r); return r; }
  r = convertir(text, cwd);
  cache.set(k, r);
  if (cache.size > 600) cache.delete(cache.keys().next().value!);
  return r;
}

const Bloque = memo(function Bloque({ html }: { html: string }) {
  return <div className="mb" dangerouslySetInnerHTML={{ __html: html }} />;
});

/** `vivo`: se está escribiendo. El último bloque se cierra (negritas, código…) antes de pintarlo, lo nuevo se funde
 *  y al final se ve el indicador de que sigue escribiendo. */
export const Markdown = memo(function Markdown({ text, onPath, cwd, vivo }: { text: string; onPath?: (p: string) => void; cwd?: string; vivo?: boolean }) {
  // Cuánto texto tenía el último bloque y cuándo apareció cada trozo: de ahí sale qué se está fundiendo.
  const cola = useRef<{ i: number; marcas: { len: number; t: number }[] }>({ i: -1, marcas: [] });
  const { partes, media } = useMemo(() => {
    const trozos = bloques(text);
    const partes = trozos.map((t, i) => {
      if (!vivo || i < trozos.length - 1) return convertido(t, cwd);
      return convertir(cerrarMarkdown(t), cwd, (largo) => {
        const ahora = performance.now();
        // Al abrir un chat a medias no se funde lo que ya había; un bloque nuevo sí aparece fundiéndose.
        if (cola.current.i !== i) cola.current = { i, marcas: [{ len: cola.current.i < 0 ? largo : 0, t: -1e9 }] };
        const marcas = cola.current.marcas;
        if (largo > marcas[marcas.length - 1].len) marcas.push({ len: largo, t: ahora });
        while (marcas.length > 2 && ahora - marcas[1].t > FUNDIDO_MS) marcas.splice(1, 1); // las ya fundidas sobran
        return frescos(marcas, ahora, FUNDIDO_MS);
      });
    });
    if (!vivo) cola.current = { i: -1, marcas: [] };
    const media = [...new Set(partes.flatMap((p) => p.media))];
    return { partes, media };
  }, [text, cwd, vivo]);

  return (
    <div className={'a' + (vivo ? ' vivo' : '')}>
      <div
        onClick={(e) => {
          const el = (e.target as HTMLElement).closest('code[data-path]') as HTMLElement | null;
          if (el && onPath) onPath(el.dataset.path!);
        }}
      >
        {partes.map((p, i) => <Bloque key={i} html={p.html} />)}
      </div>
      {media.length > 0 && <Thumbs urls={media.map((p) => fileUrl(p))} names={media} style={{ marginTop: 10 }} tall={media.every((m) => IMG_RE.test(m))} />}
    </div>
  );
});
