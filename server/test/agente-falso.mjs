#!/usr/bin/env node
// Agente ACP de mentira para los tests: responde por stdin/stdout como lo haría `agy acp` o `opencode acp`.
// Lo que haga depende del texto del mensaje: «permiso» pide permiso, «lento» tarda hasta que lo cancelen.
import readline from 'node:readline';

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
let seq = 100;
const waiting = new Map();
const ask = (method, params) => new Promise((ok) => { const id = seq++; waiting.set(id, ok); send({ id, method, params }); });
let cancelled = null;

const models = { availableModels: [{ modelId: 'falso/rapido', name: 'Rápido' }, { modelId: 'falso/listo', name: 'Listo' }], currentModelId: 'falso/rapido' };

async function handle(m) {
  const p = m.params || {};
  switch (m.method) {
    case 'initialize':
      return send({ id: m.id, result: { protocolVersion: 1, agentInfo: { name: 'falso', title: 'Agente falso', version: '0.0.1' }, agentCapabilities: { loadSession: true, promptCapabilities: { image: false } } } });
    case 'session/new':
      if (process.env.FALSO_SIN_LOGIN) return send({ id: m.id, error: { code: -32000, message: 'Authentication required' } });
      return send({ id: m.id, result: { sessionId: 'ses-1', models, modes: { availableModes: [{ id: 'build', name: 'Construir' }, { id: 'plan', name: 'Planear' }], currentModeId: 'build' } } });
    case 'session/load':
      // Al cargar, el agente vuelve a contar la conversación antigua.
      update(p.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'REPETIDO' } });
      return send({ id: m.id, result: { models } });
    case 'session/set_model': return send({ id: m.id, result: {} });
    case 'session/set_mode': return send({ id: m.id, result: {} });
    case 'session/cancel': if (cancelled) cancelled(); return;
    case 'session/prompt': {
      const text = p.prompt.map((b) => b.text || '').join(' ');
      const sid = p.sessionId;
      if (text.includes('eco')) {
        // Repite lo que le ha llegado (todos los bloques), para ver qué manda Orquesta de verdad.
        update(sid, { sessionUpdate: 'agent_message_chunk', messageId: 'e' + seq++, content: { type: 'text', text: 'RECIBIDO: ' + text } });
        return send({ id: m.id, result: { stopReason: 'end_turn' } });
      }
      if (text.includes('lento')) {
        await new Promise((ok) => { cancelled = ok; });
        return send({ id: m.id, result: { stopReason: 'cancelled' } });
      }
      if (text.includes('permiso')) {
        update(sid, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'rm basura.txt', kind: 'execute', status: 'pending', rawInput: { command: 'rm basura.txt' } });
        const r = await ask('session/request_permission', { sessionId: sid, toolCall: { toolCallId: 't1', title: 'rm basura.txt', kind: 'execute', rawInput: { command: 'rm basura.txt' } },
          options: [{ optionId: 'si', kind: 'allow_once', name: 'Permitir' }, { optionId: 'siempre', kind: 'allow_always', name: 'Siempre' }, { optionId: 'no', kind: 'reject_once', name: 'No' }] });
        const chosen = r.outcome?.optionId || r.outcome?.outcome;
        update(sid, { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: chosen === 'no' || chosen === 'cancelled' ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: 'elegido:' + chosen } }] });
        update(sid, { sessionUpdate: 'agent_message_chunk', messageId: 'm2', content: { type: 'text', text: 'elegido ' + chosen } });
        return send({ id: m.id, result: { stopReason: 'end_turn' } });
      }
      update(sid, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'pensando…' } });
      update(sid, { sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'Leer notas.md', kind: 'read', status: 'completed', locations: [{ path: '/tmp/notas.md' }], content: [{ type: 'content', content: { type: 'text', text: 'contenido' } }] });
      update(sid, { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'Hola, ' } });
      update(sid, { sessionUpdate: 'agent_message_chunk', messageId: 'm1', content: { type: 'text', text: 'soy el falso.' } });
      update(sid, { sessionUpdate: 'usage_update', used: 50, size: 200 });
      return send({ id: m.id, result: { stopReason: 'end_turn' } });
    }
    default:
      if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'no implementado' } });
  }
}

readline.createInterface({ input: process.stdin }).on('line', (l) => {
  if (!l.trim()) return;
  const m = JSON.parse(l);
  if (m.method) handle(m);
  else if (waiting.has(m.id)) { waiting.get(m.id)(m.result); waiting.delete(m.id); }
});
