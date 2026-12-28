// Script que el puente de vista previa añade a las páginas del proyecto. Solo hace algo dentro del visor de
// Orquesta (en un iframe) y cuando Orquesta lo pide: resalta el elemento bajo el ratón y, al hacer clic,
// le devuelve a Orquesta su selector y su HTML para referenciarlo en el mensaje. En la app nativa la página no va en un
// iframe: habla con ella por su puente de WebKit y se enciende con __orqElegir.
export const SELECTOR_JS = `(() => {
  const nativa = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orquesta;
  if (window.__orqSelector || (window.parent === window && !nativa)) return;
  window.__orqSelector = true;
  const decir = (m) => { if (window.parent === window) nativa.postMessage(m); else if (origin) window.parent.postMessage(m, origin); };
  let on = false, origin = null, cur = null, box = null, tag = null;

  const unico = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  // Selector corto: sube por los padres hasta que identifica un solo elemento.
  function selector(el) {
    if (el.id && unico('#' + CSS.escape(el.id))) return '#' + CSS.escape(el.id);
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e !== el && e.id && unico('#' + CSS.escape(e.id))) { parts.unshift('#' + CSS.escape(e.id)); break; }
      let s = e.tagName.toLowerCase();
      const cls = [...e.classList].filter((c) => !/[:[\\]\\/]/.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.map((c) => CSS.escape(c)).join('.');
      const p = e.parentElement;
      if (p) { const mismos = [...p.children].filter((c) => c.tagName === e.tagName); if (mismos.length > 1) s += ':nth-of-type(' + (mismos.indexOf(e) + 1) + ')'; }
      parts.unshift(s);
      if (unico(parts.join(' > '))) break;
    }
    return parts.join(' > ');
  }
  function html(el) {
    const t = el.outerHTML.replace(/\\s+/g, ' ').trim();
    return t.length > 700 ? t.slice(0, 700) + '…' : t;
  }

  function pintar(el) {
    if (!box) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #D97757;background:rgba(217,119,87,.12);border-radius:3px;transition:all .05s';
      tag = document.createElement('div');
      tag.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#D97757;color:#fff;font:600 11px/1.6 system-ui,sans-serif;padding:0 6px;border-radius:4px;white-space:nowrap;max-width:80vw;overflow:hidden;text-overflow:ellipsis';
      document.documentElement.append(box, tag);
    }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    tag.textContent = el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : '') + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
    Object.assign(tag.style, { display: 'block', left: Math.max(0, r.left) + 'px', top: (r.top > 20 ? r.top - 19 : r.bottom + 2) + 'px' });
  }
  function apagar(avisar) {
    on = false; cur = null; document.documentElement.style.cursor = '';
    if (box) { box.style.display = 'none'; tag.style.display = 'none'; }
    if (avisar) decir({ orq: 'pick-off' });
  }

  const sobre = (e) => { if (!on) return; const el = e.target; if (el && el.nodeType === 1 && el !== box && el !== tag) { cur = el; pintar(el); } };
  const parar = (e) => { if (on) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
  function elegir(e) {
    if (!on) return;
    parar(e);
    const el = e.target && e.target.nodeType === 1 ? e.target : cur;
    if (!el) return;
    decir({ orq: 'picked', selector: selector(el), html: html(el), path: location.pathname + location.search });
    apagar(false);
  }
  addEventListener('mousemove', sobre, true);
  addEventListener('click', elegir, true);
  for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'submit']) addEventListener(t, parar, true);
  addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { parar(e); apagar(true); } }, true);
  addEventListener('scroll', () => { if (on && cur) pintar(cur); }, true);

  const encender = (si) => { if (si) { on = true; document.documentElement.style.cursor = 'crosshair'; } else apagar(false); };
  if (window.parent === window) { window.__orqElegir = encender; return; }
  // Solo obedece al visor de Orquesta que la contiene.
  addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.orq !== 'pick') return;
    origin = e.origin;
    encender(e.data.on);
  });
  window.parent.postMessage({ orq: 'ready' }, '*');
})();
`;
