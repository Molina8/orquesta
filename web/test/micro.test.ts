import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

// Micrófono falso: iOS enseña el icono naranja mientras alguna pista siga viva (aunque esté silenciada).
type Pista = { readyState: string; enabled: boolean; stop: () => void };
const pistas: Pista[] = [];
const nuevaPista = (): Pista => { const p: Pista = { readyState: 'live', enabled: true, stop() { p.readyState = 'ended'; } }; pistas.push(p); return p; };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => { const p = nuevaPista(); return { getTracks: () => [p], getAudioTracks: () => [p] }; } } } });

test('al enviar se suelta el micro: la pista se para del todo, no solo se silencia', async () => {
  const { micro, enReposo, soltarMicro } = await import('../src/micro.ts');
  await micro();
  enReposo();
  assert.equal(pistas.at(-1)!.readyState, 'live'); // en reposo sigue abierto un rato, para dictar otra vez sin permiso
  soltarMicro();
  assert.equal(pistas.at(-1)!.readyState, 'ended');
});

test('sin usarlo, el micro se suelta solo al minuto', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { micro, enReposo } = await import('../src/micro.ts');
  await micro();
  enReposo();
  mock.timers.tick(59_000);
  assert.equal(pistas.at(-1)!.readyState, 'live');
  mock.timers.tick(2_000);
  assert.equal(pistas.at(-1)!.readyState, 'ended');
  mock.timers.reset();
});
