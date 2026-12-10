// Tarjetas que esperan tu respuesta: preguntas, permisos y planes.
import { useState } from 'react';
import { Icon } from '../icons';
import { act, type Pending, type Session } from '../store';
import { base } from '../util';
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

export function PendingCard({ s, p, compact }: { s: Session; p: Pending; compact?: boolean }) {
  if (p.kind === 'question') return <QuestionCard s={s} p={p} />;
  if (p.kind === 'plan') return <PlanCard s={s} p={p} compact={compact} />;
  if (p.kind === 'secreto') return <SecretCard s={s} p={p} />;
  return <PermissionCard s={s} p={p} />;
}

function PermissionCard({ s, p }: { s: Session; p: Pending }) {
  const { title, detail } = permissionSummary(p);
  const [showCmd, setShowCmd] = useState(['Bash', 'Edit', 'Write', 'MultiEdit'].includes(p.tool));
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (body: object) => { setBusy(true); try { await act(s.id, 'decide', { reqId: p.reqId, ...body }); } catch { setBusy(false); } };
  return (
    <div className="ask">
      <div className="ah"><Icon n="shield" />Permiso <span>{p.tool?.startsWith('mcp__') ? p.tool.split('__')[1] : p.tool}</span></div>
      <div className="q">Quiere {title.charAt(0).toLowerCase() + title.slice(1)}</div>
      {detail && (showCmd
        ? <div className="cmd">{detail}</div>
        : <button className="t2" style={{ fontSize: 12.5 }} onClick={() => setShowCmd(true)}>Ver detalle</button>)}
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
  const [busy, setBusy] = useState(false);
  const decide = async (body: object) => { setBusy(true); try { await act(s.id, 'decide', { reqId: p.reqId, ...body }); setValor(''); } catch { setBusy(false); } };
  const guardar = () => { if (valor) decide({ behavior: 'allow', valor, ambito, env }); };
  const url = typeof i.donde === 'string' && /^https:\/\/\S+$/.test(i.donde) ? i.donde : null;
  return (
    <div className="ask">
      <div className="ah"><Icon n="lock" />Secreto <span style={{ fontFamily: 'var(--mono, monospace)' }}>{i.nombre}</span></div>
      <div className="q">{i.motivo || `Necesita ${i.nombre}`}</div>
      {i.donde && <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>Se consigue en {url ? <a href={url} target="_blank" rel="noreferrer noopener">{url}</a> : i.donde}</div>}
      {!otro ? <>
        <div className="t3" style={{ fontSize: 13 }}>Ya tienes {i.nombre} en la bóveda.</div>
        <div className="btns">
          <button className="btn go" disabled={busy} onClick={() => decide({ behavior: 'allow', usar: true, env: true })}>Usar el guardado</button>
          <button className="btn" disabled={busy} onClick={() => setOtro(true)}>Dar otro</button>
          <button className="btn no" disabled={busy} onClick={() => decide({ behavior: 'deny' })}>No dar</button>
        </div>
      </> : <>
        <CampoSecreto value={valor} onChange={setValor} onEnter={guardar} autoFocus />
        {i.proyecto && <>
          <button className="opt" onClick={() => setAmbito('proyecto')}><span className={'radio' + (ambito === 'proyecto' ? ' on' : '')} /><div>Solo este proyecto</div></button>
          <button className="opt" onClick={() => setAmbito('todos')}><span className={'radio' + (ambito === 'todos' ? ' on' : '')} /><div>Todos los proyectos<small>También para otras sesiones y batutas</small></div></button>
        </>}
        <button className="opt" onClick={() => setEnv(!env)}><span className={'radio sq' + (env ? ' on' : '')} /><div>Escribirlo en el .env<small title={`${i.carpeta}/.env`}>En la carpeta {String(i.carpeta || '').split('/').filter(Boolean).pop()}, fuera de git</small></div></button>
        <div className="t3" style={{ fontSize: 12, marginTop: 4 }}>La IA no verá el valor: se guarda cifrado en esta máquina.</div>
        <div className="btns">
          <button className="btn go" disabled={busy || !valor} onClick={guardar}>Guardar</button>
          <button className="btn no" disabled={busy} onClick={() => decide({ behavior: 'deny' })}>No dar</button>
        </div>
      </>}
    </div>
  );
}
