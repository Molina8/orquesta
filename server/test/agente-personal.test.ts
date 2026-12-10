import { test } from 'node:test';
import assert from 'node:assert/strict';

async function montar(inicial: any = {}) {
  const { crearAgentePersonal } = await import('../src/agente-personal.ts');
  const { db } = await import('../src/db.ts');
  let cfg: any = { ...inicial };
  const abiertas: { cerrada: boolean }[] = [];
  const ap = crearAgentePersonal({
    db, cfg: () => cfg, guardar: (p) => { cfg = { ...cfg, ...p }; }, avisar: () => {},
    proyectos: () => [{ id: 'p1', name: 'Sella', path: '/x' }, { id: 'p2', name: 'Banco', path: '/y' }],
    deps: { proyectos: () => [], permitidos: () => [], sesiones: () => [], crear: async () => ({ id: '', nombre: '', estado: '' }), enviar: async () => {} },
    abrir: () => { const s = { cerrada: false, close() { s.cerrada = true; } }; abiertas.push(s); return s as any; },
  });
  return { ap, abiertas, cfg: () => cfg };
}

test('agente personal: apagado por defecto', async () => {
  const { ap, abiertas } = await montar();
  ap.sincronizar();
  assert.equal(abiertas.length, 0);
  assert.equal(ap.vista().abierta, false);
});

test('agente personal: activar abre la puerta y desactivar la cierra, sin reiniciar', async () => {
  const { ap, abiertas } = await montar();
  ap.guardar({ url: 'https://volley-unstirred-yoga.ngrok-free.dev/', proyectos: ['p1'], activo: true });
  assert.equal(abiertas.length, 1);
  assert.equal(ap.vista().abierta, true);
  assert.equal(ap.vista().url, 'https://volley-unstirred-yoga.ngrok-free.dev');
  ap.guardar({ activo: false });
  assert.equal(abiertas[0].cerrada, true);
  assert.equal(ap.vista().abierta, false);
});

test('agente personal: sin dirección pública no se abre', async () => {
  const { ap, abiertas } = await montar();
  assert.throws(() => ap.guardar({ activo: true }), /dirección pública/);
  assert.equal(abiertas.length, 0);
});

test('agente personal: valida la dirección y los proyectos', async () => {
  const { ap, cfg } = await montar();
  for (const u of ['http://x.ngrok-free.dev', 'https://x.ngrok-free.dev/algo', 'https://x.ngrok-free.dev?a=1', 'no es url', 'https://127.0.0.1']) {
    assert.throws(() => ap.guardar({ url: u }), /dirección/, u);
  }
  assert.throws(() => ap.guardar({ proyectos: ['p1', 'inventado'] }), /proyecto/);
  ap.guardar({ proyectos: ['p2'] });
  assert.deepEqual(cfg().proyectos, ['p2']);
  ap.guardar({ url: '' });
  assert.equal(cfg().url, null);
});

test('agente personal: aprobar, rechazar y revocar pasan por OAuth', async () => {
  const { ap } = await montar({ url: 'https://volley-unstirred-yoga.ngrok-free.dev', activo: true });
  const crypto = await import('node:crypto');
  const c = ap.oauth.registrar({ client_name: 'Instinct', redirect_uris: ['https://app.instinct.com/cb'] });
  const ch = crypto.createHash('sha256').update('v'.repeat(50)).digest('base64url');
  const p = await ap.oauth.iniciar({ response_type: 'code', client_id: c.client_id, redirect_uri: 'https://app.instinct.com/cb', code_challenge: ch, code_challenge_method: 'S256' });
  assert.equal(ap.vista().pendientes.length, 1);
  ap.decidir(p.id, true);
  assert.equal(ap.vista().pendientes.length, 0);
  const code = new URL(ap.oauth.estado(p.id).redirect!).searchParams.get('code')!;
  await ap.oauth.canjear({ grant_type: 'authorization_code', code, redirect_uri: 'https://app.instinct.com/cb', code_verifier: 'v'.repeat(50) });
  assert.equal(ap.vista().conexiones.length, 1);
  ap.revocar(c.client_id);
  assert.equal(ap.vista().conexiones.length, 0);
});

test('proyectos por asistente: cada uno los suyos; sin lista propia hereda la común', async () => {
  const { permitidosDe } = await import('../src/agente-personal.ts');
  assert.deepEqual(permitidosDe({ proyectos: ['p1'] }, 'muse'), ['p1']);
  assert.deepEqual(permitidosDe({ proyectos: ['p1'], permisos: { muse: ['p2'] } }, 'muse'), ['p2']);
  assert.deepEqual(permitidosDe({ proyectos: ['p1'], permisos: { muse: [] } }, 'muse'), []);
  assert.deepEqual(permitidosDe({ proyectos: ['p1'] }, undefined), ['p1']);
  assert.deepEqual(permitidosDe({}, 'muse'), []);
});

test('proyectos por asistente: se guardan, se validan, uno nuevo empieza sin ninguno y al quitarlo se borran', async () => {
  const { ap, cfg } = await montar({ url: 'https://volley-unstirred-yoga.ngrok-free.dev', activo: true, proyectos: ['p1', 'p2'] });
  const crypto = await import('node:crypto');
  const c = ap.oauth.registrar({ client_name: 'Instinct', redirect_uris: ['https://app.instinct.com/cb'] });
  const ch = crypto.createHash('sha256').update('v'.repeat(50)).digest('base64url');
  const p = await ap.oauth.iniciar({ response_type: 'code', client_id: c.client_id, redirect_uri: 'https://app.instinct.com/cb', code_challenge: ch, code_challenge_method: 'S256' });
  ap.decidir(p.id, true);
  assert.deepEqual(cfg().permisos[c.client_id], [], 'uno nuevo no hereda: tú le das permiso');
  const code = new URL(ap.oauth.estado(p.id).redirect!).searchParams.get('code')!;
  await ap.oauth.canjear({ grant_type: 'authorization_code', code, redirect_uri: 'https://app.instinct.com/cb', code_verifier: 'v'.repeat(50) });
  assert.deepEqual(ap.vista().conexiones.find((x: any) => x.client_id === c.client_id)?.proyectos, []);

  ap.guardar({ permisos: { client_id: c.client_id, proyectos: ['p2', 'p2'] } });
  assert.deepEqual(cfg().permisos[c.client_id], ['p2']);
  assert.deepEqual(ap.vista().conexiones.find((x: any) => x.client_id === c.client_id)?.proyectos, ['p2']);
  assert.throws(() => ap.guardar({ permisos: { client_id: c.client_id, proyectos: ['inventado'] } }), /proyecto/);
  assert.throws(() => ap.guardar({ permisos: { client_id: 'nadie', proyectos: ['p1'] } }), /asistente/);

  ap.revocar(c.client_id);
  assert.equal(cfg().permisos[c.client_id], undefined);
});
