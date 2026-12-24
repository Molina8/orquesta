// Composer: adjuntos, modelo, anillo de contexto, modo de permisos y enviar/parar.
import { useEffect, useRef, useState } from 'react';
import { getDraft, onDraft, setDraft, type DraftAtt } from '../drafts';
import { Icon } from '../icons';
import { Marca } from '../marcas';
import { cambiarAgente } from './CambiarAgente';
import { AGENT_LABEL, act, addOutbox, api, dropOutbox, setPrefs, toast, upload, usePrefs, useStore, type SendHow, type Session } from '../store';
import { EFFORTS, MODES, acpModes, effortLabel, extraerSecreto, familyOf, modeInfo, modelHint } from '../util';
import { ofrecerGuardarClave } from './Boveda';
import { Thumbs } from './Media';
import { useDictation } from '../voice';
import { soltarMicro } from '../micro';
import { ContextButton } from './ContextPop';
import { MenuItem, Popover, Ring, useMenu } from './ui';

type Att = { path: string; url: string; name: string; uploading?: boolean };
type Sug = { label: string; hint?: string; value: string; tag?: string };
type SugState = { kind: '/' | '@'; q: string; start: number; items: Sug[]; i: number };
const cmdCache = new Map<string, Promise<Sug[]>>();
const loadCommands = (sid?: string) => {
  const k = sid || '';
  if (!cmdCache.has(k)) cmdCache.set(k, api<{ commands: { name: string; description: string; kind: string }[] }>(`/api/commands${sid ? `?session=${sid}` : ''}`)
    .then((d) => d.commands.map((c) => ({ label: '/' + c.name, hint: c.description, value: '/' + c.name + ' ', tag: c.kind }))).catch(() => []));
  return cmdCache.get(k)!;
};
const isTouch = () => matchMedia('(hover: none)').matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
// Formas de enviar mientras Claude trabaja.
const HOW: { id: SendHow; label: string; hint: string; key: string; icon: string }[] = [
  { id: 'ahora', label: 'Al momento', hint: 'Lo lee al terminar el paso que está haciendo y corrige el rumbo sin parar', key: 'Intro', icon: 'up' },
  { id: 'cola', label: 'Encolar', hint: 'Espera a que termine y se envía como mensaje nuevo', key: 'Alt+Intro', icon: 'clock' },
  { id: 'parar', label: 'Parar y enviar', hint: 'Interrumpe lo que hace y le manda esto', key: isMac ? '⌘+Intro' : 'Ctrl+Intro', icon: 'stop' },
];
/** Texto de un mensaje en cola sin las líneas de adjuntos, y cuántos lleva. */
const queuedText = (t: string) => {
  const imgs = t.split('\n').filter((l) => l.startsWith('[Imagen adjunta: '));
  return { text: t.split('\n').filter((l) => !l.startsWith('[Imagen adjunta: ')).join('\n'), imgs: imgs.length };
};

export function Composer({ s, onSend, model, effort, mode, setModel, setEffort, setMode, placeholder, autoFocus }: {
  s?: Session; onSend?: (text: string, atts: string[], urls: string[]) => Promise<void> | void;
  model?: string | null; effort?: string | null; mode?: string | null;
  setModel?: (m: string) => void; setEffort?: (e: string) => void; setMode?: (m: string) => void;
  placeholder?: string; autoFocus?: boolean;
}) {
  const key = s?.id || 'nueva';
  const keyRef = useRef(key);
  keyRef.current = key;
  // El texto y los adjuntos van ligados a su sesión (`k`): al cambiar de chat no se mezclan ni se pisan.
  const [d, setD] = useState<{ k: string; text: string; atts: Att[] }>(() => ({ k: key, ...getDraft(key) }));
  const cur: typeof d = d.k === key ? d : { k: key, ...getDraft(key) };
  const { text, atts } = cur;
  const upd = (f: (o: typeof d) => Partial<typeof d>) => setD((o) => { const b = o.k === keyRef.current ? o : { k: keyRef.current, ...getDraft(keyRef.current) }; return { ...b, ...f(b) }; });
  const setText = (v: string | ((x: string) => string)) => upd((o) => ({ text: typeof v === 'function' ? v(o.text) : v }));
  const setAtts = (v: Att[] | ((a: Att[]) => Att[])) => upd((o) => ({ atts: typeof v === 'function' ? v(o.atts) : v }));
  const [drag, setDrag] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);
  const plus = useMenu(), modelMenu = useMenu(), modeMenu = useMenu(), howMenu = useMenu();
  const prefs = usePrefs();
  const [sug, setSug] = useState<SugState | null>(null);
  const sugSeq = useRef(0);

  // "/" al principio: órdenes y skills. "@" en cualquier sitio: archivos del proyecto.
  async function updateSug(value: string, caret: number) {
    const before = value.slice(0, caret);
    const seq = ++sugSeq.current;
    let m = before.match(/^\/([\w:.-]*)$/);
    if (m) {
      const q = m[1].toLowerCase();
      const all = await loadCommands(s?.id);
      if (seq !== sugSeq.current) return;
      const items = all.filter((c) => c.label.slice(1).toLowerCase().includes(q))
        .sort((a, b) => Number(!a.label.slice(1).toLowerCase().startsWith(q)) - Number(!b.label.slice(1).toLowerCase().startsWith(q))).slice(0, 40);
      setSug(items.length ? { kind: '/', q, start: 0, items, i: 0 } : null);
      return;
    }
    m = before.match(/(^|\s)@([^\s@]*)$/);
    if (m && s) {
      const q = m[2];
      const start = caret - q.length - 1;
      const r = await api<{ files: string[] }>(`/api/find?session=${s.id}&q=${encodeURIComponent(q)}`).catch(() => ({ files: [] }));
      if (seq !== sugSeq.current) return;
      const items = r.files.map((f) => ({ label: f.split('/').pop()!, hint: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', value: '@' + f + ' ' }));
      setSug(items.length ? { kind: '@', q, start, items, i: 0 } : null);
      return;
    }
    setSug(null);
  }
  function pick(it: Sug) {
    if (!sug) return;
    const el = ta.current!;
    const caret = el.selectionStart;
    const next = text.slice(0, sug.start) + it.value + text.slice(caret);
    setText(next); setSug(null);
    requestAnimationFrame(() => { el.focus(); const pos = sug.start + it.value.length; el.setSelectionRange(pos, pos); });
  }

  const saved = (a: Att[]): DraftAtt[] => a.filter((x) => x.path && !x.uploading).map(({ path, url, name }) => ({ path, url, name }));
  useEffect(() => { if (autoFocus && !isTouch()) ta.current?.focus(); }, [key]);
  // Cada cambio se guarda en el navegador; si el dictado termina para esta sesión, el texto aparece aquí.
  useEffect(() => { if (d.k === key) setDraft(key, { text: d.text, atts: saved(d.atts) }); }, [d, key]);
  useEffect(() => onDraft(key, (g) => setD((o) => ({ k: key, text: g.text, atts: [...g.atts, ...(o.k === key ? o.atts.filter((x) => x.uploading) : [])] }))), [key]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, window.innerHeight * 0.4) + 'px'; } }, [text, key]);

  const working = s && (s.status === 'working' || s.status === 'needs_you');
  const models = useStore((st) => st.models);
  const brake = useStore((st) => st.brake);
  // Modelo y razonamiento actuales: lo elegido para la sesión o, si no, lo que dice Claude Code y tus ajustes por defecto.
  const curAlias = familyOf(s ? s.model || s.statusline?.model : model) || 'opus';
  const curInfo = models.find((m) => m.alias === curAlias);
  const curModel = (s?.statusline?.model && familyOf(s.statusline.model) === curAlias ? s.statusline.model : curInfo?.label) || curAlias;
  const curEffort = (s ? s.effort : effort) || curInfo?.defaultEffort || null;
  const change = (body: { model?: string; effort?: string }) => { if (s) act(s.id, 'model', body).catch(() => {}); };
  const curMode = modeInfo(mode ?? s?.mode);
  // Agentes ACP: sus propios modelos y modos. Claude Code con proveedor de API: el modelo elegido al crearla.
  const acp = s?.acp || null;
  const fixedModel = !acp && !!s?.provider;
  const acpModel = acp ? acp.models.find((m) => m.id === acp.model)?.label || acp.model || 'Modelo' : null;
  const acpModos = acp ? acpModes(acp.modes) : [];
  const acpMode = acpModos.find((m) => m.id === acp?.mode);
  const ctx = s?.acp ? s.acp.context ?? undefined : s?.statusline?.context;

  async function addFiles(files: FileList | File[]) {
    const k = key;
    for (const f of Array.from(files)) {
      const name = f.name || `pegado-${Date.now()}.png`;
      const tmp: Att = { path: '', url: URL.createObjectURL(f), name, uploading: true };
      setAtts((a) => [...a, tmp]);
      try {
        const r = await upload(f, s?.id, name);
        const done = { path: r.path, url: r.url, name };
        // Si mientras subía te fuiste a otro chat, el adjunto se queda en el borrador de la sesión donde lo pusiste.
        if (keyRef.current === k) setAtts((a) => a.map((x) => (x === tmp ? done : x)));
        else { const g = getDraft(k); setDraft(k, { text: g.text, atts: [...g.atts, done] }); }
      } catch (e: any) {
        toast(`No se pudo subir ${name}: ${e.message}`, 'err');
        if (keyRef.current === k) setAtts((a) => a.filter((x) => x !== tmp));
      }
    }
  }

  const voice = useDictation(key);
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;

  async function send(how: SendHow = prefs.sendHow) {
    const t = text.trim();
    if ((!t && !atts.length) || atts.some((a) => a.uploading) || voice.phase === 'busy') return;
    // Una clave pegada no debe llegar a la IA: se ofrece guardarla en la bóveda y quitarla del mensaje.
    const clave = s && !onSend ? extraerSecreto(t) : null;
    if (clave && s) {
      const r = await ofrecerGuardarClave(s, t, clave);
      if (r === null) return;
      if (r !== 'enviar') { setD({ k: key, text: r, atts }); setDraft(key, { text: r, atts: saved(atts) }); return; }
    }
    soltarMicro(); // que no se quede el icono de micro activo en el iPhone tras enviar lo dictado
    const paths = atts.map((a) => a.path);
    const urls = atts.map((a) => a.url);
    const k = key, kept = saved(atts);
    setD({ k, text: '', atts: [] }); setDraft(k, { text: '', atts: [] });
    // Si no llega a enviarse, el mensaje vuelve al borrador para no perderlo.
    const restore = () => { if (keyRef.current === k) setD({ k, text: t, atts: kept }); else setDraft(k, { text: t, atts: kept }); };
    if (onSend) { try { await onSend(t, paths, urls); } catch (e) { restore(); throw e; } return; }
    if (!s) return;
    const busy = s.status === 'working' || s.status === 'needs_you';
    // Lo encolado lo enseña el servidor en la bandeja de la cola; lo demás aparece ya en el chat.
    const ob = String(Date.now());
    if (!(busy && how === 'cola')) addOutbox({ key: ob, sessionId: s.id, text: t, images: urls, at: Date.now(), queued: busy, how });
    act(s.id, 'send', { text: t, attachments: paths, how: busy ? how : 'ahora' }).catch(() => { dropOutbox(ob); restore(); });
  }

  const deBot = !!s?.batutaId && !s.parentId; // el modo de un bot es uno solo
  return (
    <div className="composer">
      {sug && <div className="sugg" role="listbox" onMouseDown={(e) => e.preventDefault()}>
        <div className="mh">{sug.kind === '/' ? 'Órdenes y skills' : 'Archivos'}</div>
        {sug.items.map((it, i) => (
          <button key={it.value} role="option" aria-selected={i === sug.i} className={'sg' + (i === sug.i ? ' on' : '')}
            ref={(el) => { if (i === sug.i) el?.scrollIntoView({ block: 'nearest' }); }}
            onMouseEnter={() => setSug({ ...sug, i })} onClick={() => pick(it)}>
            <Icon n={sug.kind === '/' ? (it.tag === 'skill' ? 'sparkle' : 'command') : 'file'} size={14} />
            <b>{it.label}</b>{it.hint && <span>{it.hint}</span>}
          </button>
        ))}
      </div>}
      {s?.congelada && <div className="qtray"><div className="qh"><Icon n="pause" size={13} />
        <span style={{ flex: 1, minWidth: 0 }}>Congelada por el gestor de memoria para dar aire a la máquina: seguirá sola donde iba cuando haya memoria, o al escribirle.</span>
        <button className="qb" onClick={() => act(s.id, 'descongelar')}>Descongelar ya</button></div></div>}
      {s?.queue && s.queue.length > 0 && s.status !== 'starting' && <div className="qtray">
        <div className="qh"><Icon n={s.status === 'queued' || s.retenida ? 'pause' : 'clock'} size={13} />{
          s.status === 'queued' ? (brake.on ? 'En pausa: la memoria va alta y empezará sola cuando baje' : 'En pausa: empezará cuando haya hueco')
          : s.retenida ? 'Parada: se enviará cuando se quite el freno'
          : s.queue.length === 1 ? 'En cola: se enviará cuando termine' : `${s.queue.length} en cola: se enviarán por orden cuando Claude termine`}
          {s.status === 'queued' && <button className="qb" style={{ marginLeft: 'auto' }} onClick={() => act(s.id, 'start')}>Empezar ya</button>}</div>
        {s.queue.map((x) => { const q = queuedText(x.text); return (
          <div key={x.id} className="qi">
            <span className="qt">{q.text || '(solo adjuntos)'}{q.imgs > 0 && <span className="t3"> · {q.imgs === 1 ? '1 adjunto' : `${q.imgs} adjuntos`}</span>}</span>
            {s.status !== 'queued' && <button className="qb" title="Que lo lea ya, al terminar el paso actual" onClick={() => act(s.id, 'queue', { id: x.id, action: 'now' })}>Enviar ya</button>}
            <button className="qb" title="Sacarlo de la cola y volver a escribirlo" onClick={() => { act(s.id, 'queue', { id: x.id, action: 'remove' }); setText((cur) => (cur.trim() ? q.text + '\n' + cur : q.text)); setTimeout(() => ta.current?.focus(), 0); }}>Editar</button>
            <button className="qb x" title="Quitar de la cola" aria-label="Quitar de la cola" onClick={() => act(s.id, 'queue', { id: x.id, action: 'remove' })}><Icon n="x" size={13} /></button>
          </div>); })}
      </div>}
      <div className={'cbox' + (drag ? ' drag' : '')}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}>
        {atts.length > 0 && <Thumbs urls={atts.map((a) => a.url)} names={atts.map((a) => a.name)} small onRemove={(i) => setAtts(atts.filter((_, j) => j !== i))} />}
        {voice.phase === 'busy' && <div className="transcribiendo" role="status"><span className="ondas"><i /><i /><i /><i /><i /></span>Transcribiendo el audio…</div>}
        <textarea ref={ta} rows={1} style={voice.phase === 'busy' ? { display: 'none' } : undefined} value={text} placeholder={placeholder || `Escribe a ${s?.agent && s.agent !== 'claude' ? AGENT_LABEL[s.agent] : 'Claude Code'}`} aria-label="Mensaje"
          onChange={(e) => { setText(e.target.value); updateSug(e.target.value, e.target.selectionStart); }}
          onBlur={() => setTimeout(() => setSug(null), 150)}
          onPaste={(e) => { const files = Array.from(e.clipboardData.files); if (files.length) { e.preventDefault(); addFiles(files); } }}
          onKeyDown={(e) => {
            if (sug) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = sug.items.length; setSug({ ...sug, i: (sug.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n }); return; }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); pick(sug.items[sug.i]); return; }
              if (e.key === 'Escape') { e.preventDefault(); setSug(null); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
              e.preventDefault();
              send(e.altKey ? 'cola' : e.metaKey || e.ctrlKey ? 'parar' : prefs.sendHow);
            }
            if (e.key === 'Escape' && working && s) act(s.id, 'stop');
          }} />
        {voice.phase === 'rec' ? <div className="crow rec">
          <button className="chip" onClick={voice.cancel} aria-label="Descartar"><Icon n="x" /></button>
          <span className="rec-dot" /><span className="rec-t">{mmss(voice.secs)}</span><span className="t2" style={{ fontSize: 13 }}>Escuchando…</span>
          <span style={{ flex: 1 }} />
          <button className="sendb" onClick={voice.stop} aria-label="Terminar y transcribir"><Icon n="check" /></button>
        </div> : <div className="crow">
          <button className="chip plus" onClick={plus.open} aria-label="Adjuntar"><Icon n="plus" /></button>
          {acp ? <button className="chip" onClick={modelMenu.open} title={acp.name}>{s && <Marca id={s.agent || 'claude'} size={13} />}<b>{acpModel}</b><Icon n="down" size={12} /></button>
            : fixedModel ? <span className="chip" title="Modelo del proveedor de API (fijado al crear la sesión)">{s && <Marca id={s.agent || 'claude'} size={13} />}<b>{s!.model || 'Modelo'}</b></span>
            : (setModel || s) && <button className="chip" onClick={modelMenu.open}>{s && <Marca id={s.agent || 'claude'} size={13} />}<b>{curModel}</b>{curEffort && ' ' + effortLabel(curEffort)}<Icon n="down" size={12} /></button>}
          {ctx !== undefined && ctx !== null && (s && !s.acp ? <ContextButton s={s} ctx={ctx} /> : <span className="chip" title="Contexto usado"><Ring p={ctx} c={ctx >= 70 ? 'var(--att)' : undefined} />{Math.round(ctx)}%</span>)}
          <span style={{ flex: 1 }} />
          {acp ? acpModos.length > 0 && <button className="chip mode" onClick={modeMenu.open} style={acpMode ? { ['--c' as any]: acpMode.c } : undefined}><span className="d" />{acpMode?.label || acp.mode}<Icon n="down" size={12} /></button>
            : (setMode || s) && <button className="chip mode" onClick={modeMenu.open} style={{ ['--c' as any]: curMode.c }}><span className="d" />{curMode.label}<Icon n="down" size={12} /></button>}
          {voice.ok && (voice.phase === 'busy'
            ? null
            : voice.elsewhere
              ? <button className="chip t2" onClick={voice.elsewhere === 'rec' ? voice.stop : undefined}
                title={voice.elsewhere === 'rec' ? 'Estás grabando para otra sesión: toca para terminar y transcribir allí' : 'Transcribiendo para otra sesión; el texto irá a su borrador'}>
                <span className={'st ' + (voice.elsewhere === 'rec' ? 'needs' : 'starting')} />{voice.elsewhere === 'rec' ? 'Grabando en otro chat' : 'Transcribiendo en otro chat'}</button>
              : <button className="chip mic" onClick={voice.start} aria-label="Dictar"><Icon n="mic" /></button>)}
          {working && !text.trim() && !atts.length
            ? <button className="sendb stop" onClick={() => act(s!.id, 'stop')} aria-label="Parar"><i /></button>
            : <>
              {working && <button className="chip how" onClick={howMenu.open} title="Cómo enviarlo mientras trabaja">{HOW.find((h) => h.id === prefs.sendHow)!.label}<Icon n="down" size={12} /></button>}
              <button className="sendb" onClick={() => send()} disabled={(!text.trim() && !atts.length) || atts.some((a) => a.uploading) || voice.phase === 'busy'}
                aria-label={working ? HOW.find((h) => h.id === prefs.sendHow)!.label : 'Enviar'}><Icon n={working ? HOW.find((h) => h.id === prefs.sendHow)!.icon : 'up'} /></button>
            </>}
        </div>}
      </div>
      <input ref={fileIn} type="file" multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
      <input ref={camIn} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />

      {plus.anchor && <Popover anchor={plus.anchor} onClose={plus.close} up>
        <MenuItem icon="image" label="Foto o archivo" onClick={() => { plus.close(); fileIn.current?.click(); }} />
        <MenuItem icon="camera" label="Hacer una foto" onClick={() => { plus.close(); camIn.current?.click(); }} />
      </Popover>}
      {modelMenu.anchor && acp && <Popover anchor={modelMenu.anchor} onClose={modelMenu.close} up>
        <div className="mh">Modelo de {acp.name || 'el agente'}</div>
        {acp.models.length > 0
          ? <div className="acp-models">{acp.models.map((m) => <MenuItem key={m.id} label={m.label} hint={m.label !== m.id ? m.id : undefined} on={acp.model === m.id}
              onClick={() => { modelMenu.close(); if (acp.model !== m.id) change({ model: m.id }); }} />)}</div>
          : <div className="t3" style={{ padding: '6px 10px', fontSize: 12.5 }}>Abre o escribe en la sesión para ver los modelos disponibles.</div>}
        {s && <><div className="sep" /><MenuItem icon="swap" label="Cambiar de agente…" hint="Sigue con otro agente y le pasa el contexto" onClick={() => { modelMenu.close(); cambiarAgente(s); }} /></>}
      </Popover>}
      {modeMenu.anchor && acp && <Popover anchor={modeMenu.anchor} onClose={modeMenu.close} up align="right">
        <div className="mh">{deBot ? 'Permisos del bot: su chat, sus rutinas y sus encargos' : 'Permisos'}</div>
        {acpModos.map((m) => <MenuItem key={m.id} label={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="d" style={{ width: 7, height: 7, borderRadius: '50%', background: m.c }} />{m.label}</span>} hint={m.hint} on={acp.mode === m.id} onClick={() => { modeMenu.close(); act(s!.id, 'mode', { mode: m.id }); }} />)}
      </Popover>}
      {modelMenu.anchor && !acp && <Popover anchor={modelMenu.anchor} onClose={modelMenu.close} up>
        <div className="mh">Modelo</div>
        {models.map((m) => <MenuItem key={m.alias} label={m.label} hint={modelHint(m.alias)} on={curAlias === m.alias}
          onClick={() => { modelMenu.close(); if (curAlias === m.alias) return; if (setModel) setModel(m.alias); else change({ model: m.alias }); }} />)}
        <div className="sep" />
        <div className="mh">Razonamiento</div>
        {EFFORTS.map((e) => <MenuItem key={e.id} label={e.label} hint={e.hint} on={curEffort === e.id}
          onClick={() => { modelMenu.close(); if (curEffort === e.id) return; if (setEffort) setEffort(e.id); else change({ effort: e.id }); }} />)}
        {s?.alive && <div className="mh" style={{ paddingTop: 8 }}>Al cambiarlo, la conversación se reabre en unos segundos.</div>}
        {s && <><div className="sep" /><MenuItem icon="swap" label="Cambiar de agente…" hint="Sigue con otro agente y le pasa el contexto" onClick={() => { modelMenu.close(); cambiarAgente(s); }} /></>}
      </Popover>}
      {howMenu.anchor && <Popover anchor={howMenu.anchor} onClose={howMenu.close} up align="right">
        <div className="mh">Mientras trabaja</div>
        {HOW.map((h) => <MenuItem key={h.id} icon={h.icon} on={prefs.sendHow === h.id}
          label={<span style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>{h.label}{!isTouch() && <kbd>{h.key}</kbd>}</span>} hint={h.hint}
          onClick={() => { howMenu.close(); setPrefs({ sendHow: h.id }); }} />)}
        <div className="mh" style={{ paddingTop: 8 }}>Lo eliges una vez y se queda así. Los atajos funcionan siempre.</div>
      </Popover>}
      {modeMenu.anchor && !acp && <Popover anchor={modeMenu.anchor} onClose={modeMenu.close} up align="right">
        <div className="mh">{deBot ? 'Permisos del bot: su chat, sus rutinas y sus encargos' : 'Permisos'}</div>
        {MODES.map((m) => <MenuItem key={m.id} label={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="d" style={{ width: 7, height: 7, borderRadius: '50%', background: m.c }} />{m.label}</span>} hint={m.hint} on={curMode.id === m.id}
          onClick={() => { modeMenu.close(); if (setMode) setMode(m.id); else if (s) act(s.id, 'mode', { mode: m.id }); }} />)}
      </Popover>}
    </div>
  );
}
