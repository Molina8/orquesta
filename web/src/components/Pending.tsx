// Tarjetas que esperan tu respuesta: preguntas, permisos y planes.
import { useState } from 'react';
import { Icon } from '../icons';
import { act, agentName, api, toast, type Pending, type Session } from '../store';
import { base, dondeConseguir, puedeIrEnAuto } from '../util';
import { Markdown } from './Markdown';
import { CampoSecreto } from './Boveda';

const diffLines = (a = '', b = '') => [...a.split('\n').map((l) => '− ' + l), ...b.split('\n').map((l) => '+ ' + l)].slice(0, 60).join('\n');

export function permissionSummary(p: Pending): { title: string; detail?: string } {
  const i = p.input || {};
  // Leído de la terminal (el aviso directo se cortó, p. ej. al actualizar Orquesta): solo hay el texto que se ve.
  if (i.pantalla) return { title: i.titulo || 'Hacer algo que necesita tu permiso', detail: i.detalle || undefined };
  switch (p.tool) {
    case 'Bash': return { title: i.description || 'Ejecutar un comando', detail: i.command };
    case 'Edit': return { title: `Editar ${base(i.file_path)}`, detail: `${i.file_path}\n\n${diffLines(i.old_string, i.new_string)}` };
    case 'MultiEdit': return { title: `Editar ${base(i.file_path)}`, detail: `${i.file_path}\n\n${(i.edits || []).map((e: any) => diffLines(e.old_string, e.new_string)).join('\n···\n')}` };
    case 'Write': return { title: `Crear o sobrescribir ${base(i.file_path)}`, detail: `${i.file_path}\n\n${String(i.content || '').split('\n').slice(0, 40).join('\n')}` };
    case 'NotebookEdit': return { title: `Editar ${base(i.notebook_path)}`, detail: i.notebook_path };
    case 'WebFetch': return { title: 'Leer una página web', detail: i.url };
    case 'WebSearch': return { title: `Buscar en la web «${i.query}»` };
    case 'Read': return { title: `Leer ${base(i.file_path)}`, detail: i.file_path };
    default:
      if (p.tool?.startsWith('mcp__')) { const [, srv, tool] = p.tool.split('__'); return { title: `Usar ${tool?.replace(/_/g, ' ')} de ${srv}`, detail: JSON.stringify(i, null, 2) }; }
      return { title: `Usar ${p.tool}`, detail: JSON.stringify(i, null, 2) };
  }
}
export function pendingHeadline(p: Pending) {
  if (p.kind === 'question') return p.input?.questions?.[0]?.question || 'Tiene una pregunta';
  if (p.kind === 'plan') return 'Tiene un plan listo para que lo revises';
  if (p.kind === 'secreto') return `Necesita un secreto: ${p.input?.nombre}`;
  return permissionSummary(p).title;
}

/** `enAuto`: a quién pone en Auto el botón de «no preguntar más» (por defecto, esa sesión o su bot); null, sin botón. */
export function PendingCard({ s, p, compact, enAuto }: { s: Session; p: Pending; compact?: boolean; enAuto?: { nombre: string; poner: () => Promise<unknown> } | null }) {
  if (p.kind === 'question') return <QuestionCard s={s} p={p} />;
  if (p.kind === 'plan') return <PlanCard s={s} p={p} compact={compact} />;
  if (p.kind === 'secreto') return <SecretCard s={s} p={p} />;
  return <PermissionCard s={s} p={p} enAuto={enAuto} />;
}

/** El detalle de lo que quiere hacer: si es largo, las primeras líneas y un botón para ver el resto. */
function Detalle({ texto }: { texto: string }) {
  const largo = texto.split('\n').length > 4 || texto.length > 220;
  const [todo, setTodo] = useState(false);
  return <>
    <div className={'cmd' + (largo && !todo ? ' corta' : '')}>{texto}</div>
    {largo && <button className="cmd-mas" onClick={() => setTodo(!todo)} aria-expanded={todo}>{todo ? 'Ver menos' : 'Verlo entero'}</button>}
  </>;
}

/** Pasar a «Auto»: también lo que ya esperaba sigue solo. En el chat o una rutina de un bot vale para todo el bot. */
const ponerEnAuto = (s: Session) => act(s.id, 'mode', { mode: 'auto' }).then(() => toast(s.batutaId ? 'En Auto: su chat, sus rutinas y sus encargos' : 'En Auto: ya no te preguntará por lo normal', 'ok'));

function PermissionCard({ s, p, enAuto }: { s: Session; p: Pending; enAuto?: { nombre: string; poner: () => Promise<unknown> } | null }) {
  const { title, detail } = permissionSummary(p);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (body: object) => { setBusy(true); try { await act(s.id, 'decide', { reqId: p.reqId, ...body }); } catch { setBusy(false); } };
  return (
    <div className="ask">
      <div className="ah"><Icon n="shield" />Permiso <span>{p.tool?.startsWith('mcp__') ? p.tool.split('__')[1] : p.tool}</span></div>
      <div className="q">Quiere {title.charAt(0).toLowerCase() + title.slice(1)}</div>
      {detail && <Detalle texto={detail} />}
      {denying && <textarea className="input" style={{ marginTop: 8, minHeight: 56 }} placeholder="Por qué no (opcional): el agente lo leerá" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}
      <div className="btns">
        {!denying ? <>
          <button className="btn go" disabled={busy} onClick={() => decide({ behavior: 'allow' })}>Permitir</button>
          {p.suggestions?.length > 0 && <button className="btn" disabled={busy} onClick={() => decide({ behavior: 'allow', always: true })} title="No volverá a preguntar por esto en este proyecto">Permitir siempre</button>}
          <button className="btn no" disabled={busy} onClick={() => setDenying(true)}>Denegar</button>
        </> : <>
          <button className="btn no" disabled={busy} onClick={() => decide({ behavior: 'deny', message: reason || undefined })}>Denegar</button>
          <button className="btn" onClick={() => setDenying(false)}>Volver</button>
        </>}
      </div>
      {!denying && enAuto !== null && puedeIrEnAuto(s) && <button className="btn auto" disabled={busy} title="Decide solo y para en lo arriesgado"
        onClick={async () => { setBusy(true); try { await (enAuto ? enAuto.poner() : ponerEnAuto(s)); } catch { /* ya se avisó */ } setBusy(false); }}>
        <span className="d" />No preguntar más: {enAuto ? `${enAuto.nombre} en Auto` : 'poner en Auto'}</button>}
    </div>
  );
}

function QuestionCard({ s, p }: { s: Session; p: Pending }) {
  const questions: any[] = p.input?.questions || [];
  const [sel, setSel] = useState<Record<number, string[]>>(() => Object.fromEntries(questions.map((q, i) => [i, q.multiSelect ? [] : [q.options?.[0]?.label].filter(Boolean)])));
  const [other, setOther] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const toggle = (qi: number, label: string, multi: boolean) => setSel((cur) => {
    const list = cur[qi] || [];
    return { ...cur, [qi]: multi ? (list.includes(label) ? list.filter((x) => x !== label) : [...list, label]) : [label] };
  });
  const answer = async () => {
    const answers: Record<string, string> = {};
    questions.forEach((q, i) => {
      const picked = (sel[i] || []).map((l) => (l === '__otra' ? other[i] || '' : l)).filter(Boolean);
      answers[q.question] = picked.join(', ');
    });
    setBusy(true);
    try { await act(s.id, 'decide', { reqId: p.reqId, answers }); } catch { setBusy(false); }
  };
  return (
    <div className="ask">
      {questions.map((q, qi) => (
        <div key={qi} style={qi ? { marginTop: 14 } : undefined}>
          <div className="ah"><Icon n="question" />Pregunta {q.header && <span>{q.header}</span>}</div>
          <div className="q">{q.question}</div>
          {(q.options || []).map((o: any) => {
            const on = (sel[qi] || []).includes(o.label);
            const rec = /\(recomendad[ao]\)|\(recommended\)/i.test(o.label);
            return (
              <button key={o.label} className="opt" onClick={() => toggle(qi, o.label, q.multiSelect)}>
                <span className={'radio' + (q.multiSelect ? ' sq' : '') + (on ? ' on' : '')} />
                <div>{rec ? <>{o.label.replace(/\s*\((recomendad[ao]|recommended)\)/i, '')} <span className="rec">(recomendada)</span></> : o.label}{o.description && <small>{o.description}</small>}</div>
              </button>
            );
          })}
          <button className="opt" onClick={() => toggle(qi, '__otra', q.multiSelect)}>
            <span className={'radio' + (q.multiSelect ? ' sq' : '') + ((sel[qi] || []).includes('__otra') ? ' on' : '')} />
            <div>Otra respuesta</div>
          </button>
          {(sel[qi] || []).includes('__otra') && <textarea className="input" style={{ minHeight: 56 }} placeholder="Escribe tu respuesta" value={other[qi] || ''} onChange={(e) => setOther({ ...other, [qi]: e.target.value })} autoFocus />}
        </div>
      ))}
      <div className="btns">
        <button className="btn go" disabled={busy} onClick={answer}>Responder</button>
        <button className="btn" disabled={busy} onClick={() => act(s.id, 'decide', { reqId: p.reqId, behavior: 'deny', message: 'El usuario prefiere no responder ahora.' })}>Saltar</button>
      </div>
    </div>
  );
}

function PlanCard({ s, p, compact }: { s: Session; p: Pending; compact?: boolean }) {
  const [changes, setChanges] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const decide = async (body: object) => { setBusy(true); try { await act(s.id, 'decide', { reqId: p.reqId, ...body }); } catch { setBusy(false); } };
  return (
    <div className="ask">
      <div className="ah"><Icon n="list" />Plan <span>listo para revisar</span></div>
      {!compact && <div className="plan"><Markdown text={p.input?.plan || ''} cwd={s.cwd} /></div>}
      {changes !== null && <textarea className="input" style={{ marginTop: 8 }} placeholder="Qué cambiarías del plan" value={changes} onChange={(e) => setChanges(e.target.value)} autoFocus />}
      <div className="btns">
        {changes === null ? <>
          <button className="btn go" disabled={busy} onClick={() => decide({ behavior: 'allow' })}>Aprobar</button>
          <button className="btn" disabled={busy} onClick={() => setChanges('')}>Pedir cambios</button>
        </> : <>
          <button className="btn go" disabled={busy || !changes.trim()} onClick={() => decide({ behavior: 'deny', message: changes })}>Enviar cambios</button>
          <button className="btn" onClick={() => setChanges(null)}>Volver</button>
        </>}
      </div>
    </div>
  );
}

/** Formulario de secretos: el valor va directo al servidor de Orquesta, que lo cifra; el agente solo recibe «hecho». */
function SecretCard({ s, p }: { s: Session; p: Pending }) {
  const i = p.input || {};
  const [otro, setOtro] = useState(!i.guardado);
  const [valor, setValor] = useState('');
  const [ambito, setAmbito] = useState<'proyecto' | 'todos'>(i.proyecto ? 'proyecto' : 'todos');
  const [env, setEnv] = useState(true);
  const [estado, setEstado] = useState<'' | 'enviando' | 'guardado' | 'no'>('');
  const [error, setError] = useState('');
  // Sin aviso flotante: el error se queda en la tarjeta, junto a lo que hay que corregir.
  const decide = async (body: { behavior: 'allow' | 'deny'; [k: string]: unknown }) => {
    setEstado('enviando'); setError('');
    try { await api(`/api/sessions/${s.id}/decide`, { body: { reqId: p.reqId, ...body } }); setValor(''); setEstado(body.behavior === 'allow' ? 'guardado' : 'no'); }
    catch (e: any) { setEstado(''); setError(e?.message || 'No se pudo enviar'); }
  };
  const limpio = valor.trim();
  const guardar = () => { if (limpio && estado !== 'enviando') decide({ behavior: 'allow', valor: limpio, ambito, env }); };
  const d = dondeConseguir(typeof i.donde === 'string' ? i.donde : '');
  const carpeta = String(i.carpeta || '').split('/').filter(Boolean).pop();
  const busy = estado === 'enviando';
  if (estado === 'guardado' || estado === 'no') return (
    <div className={'ask sec-hecho' + (estado === 'no' ? ' no' : '')}>
      <Icon n={estado === 'guardado' ? 'checkc' : 'x'} size={15} />
      <span>{estado === 'guardado' ? <>Guardado. {agentName(s)} ya puede usar <code>{i.nombre}</code>.</> : <>No le has dado <code>{i.nombre}</code>.</>}</span>
    </div>
  );
  return (
    <div className="ask sec">
      <div className="ah"><Icon n="lock" />Secreto <span className="sec-nombre">{i.nombre}</span></div>
      <div className="q">{i.motivo || `Necesita ${i.nombre}`}</div>
      {i.donde && <div className="sec-donde">Se consigue en {d.antes}{d.url && <a href={d.url} target="_blank" rel="noreferrer noopener">{d.texto}<Icon n="external" size={12} /></a>}{d.despues}</div>}
      {!otro ? <>
        <div className="sec-ya"><Icon n="checkc" size={14} />Ya lo tienes en la bóveda.</div>
        {error && <div className="err" role="alert">{error}</div>}
        <div className="btns">
          <button className="btn go" disabled={busy} onClick={() => decide({ behavior: 'allow', usar: true, env: true })}>{busy ? 'Enviando…' : 'Usar el guardado'}</button>
          <button className="btn" disabled={busy} onClick={() => setOtro(true)}>Dar otro</button>
          <button className="btn no" disabled={busy} onClick={() => decide({ behavior: 'deny' })}>No dar</button>
        </div>
      </> : <>
        <CampoSecreto value={valor} onChange={(v) => { setValor(v); setError(''); }} onEnter={guardar} autoFocus disabled={busy} invalido={!!error} />
        <div className="sec-nota"><Icon n="shield" size={13} />Se guarda cifrado en esta máquina. La IA no lo verá.</div>
        {error && <div className="err" role="alert">{error}</div>}
        <div className="sec-opciones">
          {i.proyecto && <div className="sec-fila">
            <span>Guardar para</span>
            <div className="seg" role="radiogroup" aria-label="Guardar para">
              <button type="button" role="radio" aria-checked={ambito === 'proyecto'} className={ambito === 'proyecto' ? 'on' : ''} onClick={() => setAmbito('proyecto')}>Este proyecto</button>
              <button type="button" role="radio" aria-checked={ambito === 'todos'} className={ambito === 'todos' ? 'on' : ''} onClick={() => setAmbito('todos')} title="También para otras sesiones y batutas">Todos</button>
            </div>
          </div>}
          <button type="button" className="sec-check" role="checkbox" aria-checked={env} onClick={() => setEnv(!env)} title={`${i.carpeta}/.env`}>
            <span className={'radio sq' + (env ? ' on' : '')} /><span>Escribirlo en el .env{carpeta ? <> de <b>{carpeta}</b></> : null}</span><small>fuera de git</small>
          </button>
        </div>
        <div className="btns">
          <button className="btn go" disabled={busy || !limpio} onClick={guardar}>{busy ? 'Guardando…' : 'Guardar'}</button>
          <button className="btn no" disabled={busy} onClick={() => decide({ behavior: 'deny' })}>No dar</button>
        </div>
      </>}
    </div>
  );
}
