// Recetas (encargos que repites), tareas programadas que las lanzan solas y el parte de la mañana.
import { useEffect, useState } from 'react';
import { Icon, PROJECT_ICONS, ProjIcon, glyphOf } from '../icons';
import { api, go, toast, useStore } from '../store';
import { EFFORTS, MODES, ago, colorBg, modelName } from '../util';
import { Modal, ask } from './ui';

export type Recipe = { id: string; name: string; prompt: string; project_id: string | null; model: string | null; effort: string | null; mode: string | null; role: string | null; icon: string };
type Schedule = { id: string; recipe_id: string; project_id: string | null; days: string; time: string; enabled: number; last_run: number | null; last_session: string | null };
const DAYS = ['D', 'L', 'M', 'X', 'J', 'V', 'S']; // getDay(): 0 = domingo
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

let cache: { recipes: Recipe[]; schedules: Schedule[]; parteHora: string | null } | null = null;
export const loadRecipes = () => api<NonNullable<typeof cache>>('/api/recipes').then((d) => (cache = d));

export function runRecipe(r: Recipe, projectId?: string) {
  return api(`/api/recipes/${r.id}/run`, { body: { projectId } }).then((s) => go(`s/${s.id}`)).catch((e) => toast(e.message, 'err'));
}
const daysText = (d: string) => {
  const set = d.split(',').map(Number);
  if (set.length === 7) return 'Todos los días';
  if (set.length === 5 && [1, 2, 3, 4, 5].every((x) => set.includes(x))) return 'De lunes a viernes';
  return DAY_ORDER.filter((x) => set.includes(x)).map((x) => ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][x]).join(', ');
};

export function Recetas() {
  const [d, setD] = useState(cache);
  const [edit, setEdit] = useState<Partial<Recipe> | null>(null);
  const [sched, setSched] = useState<Partial<Schedule> | null>(null);
  const projects = useStore((s) => s.projects);
  const reload = () => loadRecipes().then(setD).catch((e) => toast(e.message, 'err'));
  useEffect(() => { reload(); }, []);
  const proj = (id: string | null) => projects.find((p) => p.id === id);

  return (
    <div className="page">
      <div className="page-in">
        <div className="page-h"><h1>Recetas</h1><button className="btn go" onClick={() => setEdit({ icon: '📝' })}><Icon n="plus" size={14} />Nueva receta</button></div>
        <div className="t2" style={{ fontSize: 13.5, marginBottom: 16, lineHeight: 1.5 }}>Encargos que repites a menudo. Lánzalos con un toque o prográmalos para que se hagan solos.</div>

        {d && !d.recipes.length && <div className="empty-box">Aún no tienes recetas. Ejemplos: «Revisa las dependencias y dime qué hay que actualizar», «Pasa los tests y arregla lo que falle», «Resume los commits de ayer».</div>}
        <div className="rc-list">{d?.recipes.map((r) => {
          const p = proj(r.project_id);
          return (
            <div key={r.id} className="rc">
              <span className="rc-i"><Icon n={glyphOf(r.icon)} size={17} /></span>
              <div style={{ minWidth: 0, flex: 1 }} role="button" onClick={() => setEdit(r)}>
                <div className="rc-n">{r.name}{r.role === 'directora' && <Icon n="batuta" size={12} />}</div>
                <div className="rc-s">{[p ? p.name : 'Cualquier proyecto', r.model && modelName(r.model) || r.model].filter(Boolean).join(' · ')} — {r.prompt.slice(0, 90)}</div>
              </div>
              <button className="btn" onClick={() => setSched({ recipe_id: r.id, project_id: r.project_id, days: '1,2,3,4,5', time: '08:00' })} title="Programar"><Icon n="calendar" size={14} /></button>
              <button className="btn go" onClick={() => runRecipe(r)}><Icon n="play" size={13} />Lanzar</button>
            </div>
          );
        })}</div>

        <h2 className="sub-h" style={{ marginTop: 32, marginBottom: 8 }}>Tareas programadas</h2>
        {d && !d.schedules.length && <div className="t3" style={{ fontSize: 13 }}>Nada programado. Usa el calendario de una receta para que se lance sola.</div>}
        <div className="rc-list">{d?.schedules.map((s) => {
          const r = d.recipes.find((x) => x.id === s.recipe_id);
          const p = proj(s.project_id || r?.project_id || null);
          return (
            <div key={s.id} className={'rc' + (s.enabled ? '' : ' off')}>
              <span className="rc-time">{s.time}</span>
              <div style={{ minWidth: 0, flex: 1 }} role="button" onClick={() => setSched(s)}>
                <div className="rc-n">{r?.name || 'Receta borrada'}</div>
                <div className="rc-s">{daysText(s.days)}{p ? ` · ${p.name}` : ''}{s.last_run ? ` · última vez ${ago(s.last_run)}` : ''}</div>
              </div>
              <button className={'switch' + (s.enabled ? ' on' : '')} role="switch" aria-checked={!!s.enabled} aria-label="Activada"
                onClick={() => api('/api/schedules', { body: { ...s, enabled: s.enabled ? 0 : 1 } }).then(reload)}><i /></button>
            </div>
          );
        })}</div>

        <h2 className="sub-h" style={{ marginTop: 32, marginBottom: 4 }}>Parte de la mañana</h2>
        <div className="limit">
          <div style={{ flex: 1, minWidth: 0 }}><div className="lb">Avisarme cada mañana con un resumen</div><div className="lh">Qué terminó, qué te espera y qué proyectos tienen cambios sin commit</div></div>
          <div className="seg">{[null, '07:30', '08:30', '09:30'].map((h) => (
            <button key={h || 'no'} className={(d?.parteHora || null) === h ? 'on' : ''} onClick={() => api('/api/parte', { method: 'PATCH', body: { hora: h } }).then(reload)}>{h || 'No'}</button>))}</div>
        </div>
      </div>
      {edit && <RecipeDialog r={edit} onClose={() => setEdit(null)} onSaved={reload} />}
      {sched && d && <ScheduleDialog s={sched} recipes={d.recipes} onClose={() => setSched(null)} onSaved={reload} />}
    </div>
  );
}

function RecipeDialog({ r, onClose, onSaved }: { r: Partial<Recipe>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Recipe>>(r);
  const projects = useStore((s) => s.projects);
  const models = useStore((s) => s.models);
  const set = (k: keyof Recipe, v: any) => setF({ ...f, [k]: v || null });
  const [picking, setPicking] = useState(false);
  const save = () => api('/api/recipes', { body: f }).then(() => { onSaved(); onClose(); }).catch((e) => toast(e.message, 'err'));
  return (
    <Modal onClose={onClose} width={520}>
      <h3>{r.id ? 'Editar receta' : 'Nueva receta'}</h3>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="input rc-pick" onClick={() => setPicking(!picking)} aria-label="Icono" title="Icono"><Icon n={glyphOf(f.icon)} size={18} /></button>
        <input className="input" placeholder="Nombre (p. ej. «Revisar dependencias»)" value={f.name || ''} onChange={(e) => set('name', e.target.value)} autoFocus />
      </div>
      {picking && <div className="emojis" style={{ marginTop: 8 }}>{PROJECT_ICONS.map((e) => <button key={e} className={glyphOf(f.icon) === e ? 'on' : ''} onClick={() => { set('icon', e); setPicking(false); }} aria-label={e}><Icon n={e} size={17} /></button>)}</div>}
      <label>Encargo</label>
      <textarea className="input" rows={6} placeholder="Lo que le dirías al agente, completo" value={f.prompt || ''} onChange={(e) => set('prompt', e.target.value)} />
      <div className="grid2">
        <div><label>Proyecto</label><select className="input" value={f.project_id || ''} onChange={(e) => set('project_id', e.target.value)}>
          <option value="">El que elijas al lanzarla</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label>Modelo</label><select className="input" value={f.model || ''} onChange={(e) => set('model', e.target.value)}>
          <option value="">Por defecto</option>{models.map((m) => <option key={m.alias} value={m.alias}>{m.label}</option>)}</select></div>
        <div><label>Razonamiento</label><select className="input" value={f.effort || ''} onChange={(e) => set('effort', e.target.value)}>
          <option value="">Por defecto</option>{EFFORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
        <div><label>Permisos</label><select className="input" value={f.mode || ''} onChange={(e) => set('mode', e.target.value)}>
          <option value="">Por defecto</option>{MODES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
      </div>
      <label className="check"><input type="checkbox" checked={f.role === 'directora'} onChange={(e) => set('role', e.target.checked ? 'directora' : null)} />Como directora (reparte el trabajo entre varias sesiones)</label>
      <div className="foot">
        {r.id && <button className="btn no" style={{ marginRight: 'auto' }} onClick={() => ask({ title: `¿Borrar «${r.name}»?`, text: 'También se borran sus tareas programadas.', ok: 'Borrar', danger: true })
          .then((y) => { if (y) api(`/api/recipes/${r.id}`, { method: 'DELETE' }).then(() => { onSaved(); onClose(); }); })}>Borrar</button>}
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn go" onClick={save} disabled={!f.name?.trim() || !f.prompt?.trim()}>Guardar</button>
      </div>
    </Modal>
  );
}

function ScheduleDialog({ s, recipes, onClose, onSaved }: { s: Partial<Schedule>; recipes: Recipe[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Schedule>>(s);
  const projects = useStore((st) => st.projects);
  const days = new Set((f.days || '').split(',').filter(Boolean).map(Number));
  const toggle = (d: number) => { const n = new Set(days); if (n.has(d)) n.delete(d); else n.add(d); setF({ ...f, days: [...n].join(',') }); };
  const save = () => api('/api/schedules', { body: f }).then(() => { onSaved(); onClose(); }).catch((e) => toast(e.message, 'err'));
  return (
    <Modal onClose={onClose} width={460}>
      <h3>{s.id ? 'Tarea programada' : 'Programar receta'}</h3>
      <label>Receta</label>
      <select className="input" value={f.recipe_id || ''} onChange={(e) => setF({ ...f, recipe_id: e.target.value })}>{recipes.map((r) => <option key={r.id} value={r.id}>{r.icon} {r.name}</option>)}</select>
      <label>Proyecto</label>
      <select className="input" value={f.project_id || ''} onChange={(e) => setF({ ...f, project_id: e.target.value || null })}>
        <option value="">El de la receta</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <label>Días</label>
      <div className="days">{DAY_ORDER.map((d) => <button key={d} className={days.has(d) ? 'on' : ''} onClick={() => toggle(d)}>{DAYS[d]}</button>)}</div>
      <label>Hora</label>
      <input className="input" type="time" value={f.time || '08:00'} onChange={(e) => setF({ ...f, time: e.target.value })} style={{ width: 130 }} />
      <div className="t3" style={{ fontSize: 12, marginTop: 10 }}>Se abre una sesión nueva con el encargo y te avisa cuando termine. Si el servidor estaba apagado a esa hora, se lanza al encenderse si no han pasado más de 2 horas.</div>
      <div className="foot">
        {s.id && <button className="btn no" style={{ marginRight: 'auto' }} onClick={() => api(`/api/schedules/${s.id}`, { method: 'DELETE' }).then(() => { onSaved(); onClose(); })}>Quitar</button>}
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn go" onClick={save}>Guardar</button>
      </div>
    </Modal>
  );
}

// ---------- parte de la mañana (en la pantalla de inicio) ----------
type Brief = {
  hours: number; line: string; finished: { id: string; name: string; at: number; summary: string; unseen: boolean }[]; needs: { id: string; name: string }[];
  working: { id: string; name: string }[]; queued: number; dirty: { id: string; name: string; icon: string; color?: string; files: number }[]; upcoming: { time: string; name: string }[];
  usage: { h5: number | null; d7: number | null } | null;
};
export function Parte({ compact }: { compact?: boolean }) {
  const [b, setB] = useState<Brief | null>(null);
  const [open, setOpen] = useState(!compact);
  const sessions = useStore((s) => s.sessions.length);
  useEffect(() => { api<Brief>('/api/brief?h=12').then(setB).catch(() => {}); }, [sessions]);
  if (!b) return null;
  const hour = new Date().getHours();
  const hello = hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches';
  return (
    <div className="parte">
      <button className="parte-h" onClick={() => setOpen(!open)}><b>{hello}</b><span>{b.line}</span><Icon n={open ? 'down' : 'right'} size={13} /></button>
      {open && <div className="parte-b">
        {b.finished.length > 0 && <div className="pt-sec"><div className="pt-t">Terminó en las últimas {b.hours} h</div>
          {b.finished.slice(0, 6).map((f) => <button key={f.id} className="pt-row" onClick={() => go(`s/${f.id}`)}>
            <span className={'pt-dot' + (f.unseen ? ' new' : '')} /><span className="pt-n">{f.name}</span><span className="pt-x">{f.summary}</span></button>)}</div>}
        {b.dirty.length > 0 && <div className="pt-sec"><div className="pt-t">Cambios sin commit</div>
          <div className="pt-chips">{b.dirty.map((p) => <span key={p.id} className="pchip" style={{ background: colorBg('gray') }}><ProjIcon icon={p.icon} color={p.color} size={14} />{p.name} · {p.files}</span>)}</div></div>}
        {b.upcoming.length > 0 && <div className="pt-sec"><div className="pt-t">Hoy se lanzará</div>
          {b.upcoming.map((u, i) => <div key={i} className="pt-row static"><span className="pt-n">{u.time}</span><span className="pt-x">{u.name}</span></div>)}</div>}
        {!b.finished.length && !b.dirty.length && !b.upcoming.length && <div className="t3" style={{ fontSize: 13 }}>Nada que contar todavía.</div>}
      </div>}
    </div>
  );
}
