// Texto de Claude: markdown completo; las rutas se pueden tocar y las imágenes mencionadas salen en miniatura.
import { memo, useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { IMG_RE, MEDIA_RE, fileUrl } from '../util';
import { Thumbs } from './Media';

marked.setOptions({ gfm: true, breaks: false });
const PATH_RE = /^(\/|~\/)[^\s`'"<>]+$/;

export const Markdown = memo(function Markdown({ text, onPath, cwd }: { text: string; onPath?: (p: string) => void; cwd?: string }) {
  const { html, media } = useMemo(() => {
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
    return { html: doc.body.innerHTML, media };
  }, [text, cwd]);

  return (
    <div className="a">
      <div
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          const el = (e.target as HTMLElement).closest('code[data-path]') as HTMLElement | null;
          if (el && onPath) onPath(el.dataset.path!);
        }}
      />
      {media.length > 0 && <Thumbs urls={media.map((p) => fileUrl(p))} names={media} style={{ marginTop: 10 }} tall={media.every((m) => IMG_RE.test(m))} />}
    </div>
  );
});
