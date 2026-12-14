import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAgyUsage } from '../src/cuotas.ts';

test('parseAgyUsage: interpreta cuota semanal de `agy usage --json`', () => {
  const now = 1_700_000_000_000;
  const raw = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          buckets: [{
            id: 'gemini-weekly',
            name: 'Weekly Limit Remaining',
            window: 'weekly',
            remaining_fraction: 0.9058,
            reset_time: '2026-12-16T18:47:52Z',
          }],
        }],
      },
    },
  });
  const c = parseAgyUsage(raw, now)!;
  assert.equal(c.h5, undefined);
  assert.equal(c.d7, 9.4);
  assert.equal(c.r7, Date.parse('2026-12-16T18:47:52Z'));
  assert.equal(c.at, now);
});

test('parseAgyUsage: interpreta ventanas de 5 horas y semanal juntas', () => {
  const raw = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-5h', window: 'five_hour', remaining_fraction: 0.75, reset_time: '2026-12-11T21:00:00Z' },
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.4, reset_time: '2026-12-16T18:00:00Z' },
          ],
        }],
      },
    },
  });
  const c = parseAgyUsage(raw, 123)!;
  assert.equal(c.h5, 25);
  assert.equal(c.d7, 60);
  assert.equal(c.r5, Date.parse('2026-12-11T21:00:00Z'));
  assert.equal(c.r7, Date.parse('2026-12-16T18:00:00Z'));
});

test('parseAgyUsage: devuelve null si el JSON no es válido o falló', () => {
  assert.equal(parseAgyUsage('no es json'), null);
  assert.equal(parseAgyUsage(JSON.stringify({ status: 'ERROR' })), null);
});

const H = 3600e3;

test('cuota de Claude: una lectura vieja de otra sesión no pisa a la vigente, ni cambia al cerrar sesiones', async () => {
  const { apuntarCuotaClaude, cuotasSnapshot, olvidarCuotaClaude } = await import('../src/cuotas.ts');
  olvidarCuotaClaude();
  const t = Date.now(), r5 = t + 2 * H, r7 = t + 80 * H;
  apuntarCuotaClaude({ h5: 32, r5, d7: 41, r7 }, { now: t });
  apuntarCuotaClaude({ h5: 12, r5, d7: 24, r7 }, { now: t + 10 });
  assert.deepEqual(cuotasSnapshot().claude, { h5: 32, r5, d7: 41, r7, at: t });
  // Al reiniciarse las 5 horas, una sesión parada manda solo la semana: la ventana de 5 h no desaparece a medias.
  apuntarCuotaClaude({ d7: 26, r7 }, { now: t + 20 });
  assert.equal(cuotasSnapshot().claude!.h5, 32);
  assert.equal(cuotasSnapshot().claude!.d7, 41);
  // Sube dentro de la misma ventana.
  apuntarCuotaClaude({ h5: 40, r5: r5 + 1000, d7: 42, r7 }, { now: t + 30 });
  assert.equal(cuotasSnapshot().claude!.h5, 40);
});

test('cuota de Claude: ventana nueva, caducadas, cambio de cuenta y reinicio anticipado', async () => {
  const { apuntarCuotaClaude, cuotasSnapshot, olvidarCuotaClaude } = await import('../src/cuotas.ts');
  olvidarCuotaClaude();
  const t = Date.now(), r5 = t + H, r7 = t + 80 * H;
  apuntarCuotaClaude({ h5: 90, r5, d7: 50, r7 }, { now: t });
  apuntarCuotaClaude({ h5: 5, r5: t - 1, d7: 99, r7: t - 1 }, { now: t }); // ya caducada: no cuenta
  assert.equal(cuotasSnapshot().claude!.d7, 50);
  apuntarCuotaClaude({ h5: 3, r5: r5 + 5 * H }, { now: t }); // ventana posterior
  assert.equal(cuotasSnapshot().claude!.h5, 3);
  apuntarCuotaClaude({ h5: 70, r5 }, { now: t }); // anterior y parada: no vuelve atrás
  assert.equal(cuotasSnapshot().claude!.h5, 3);
  // Acaba de hablar con la API (es de ahora): manda aunque su ventana acabe antes (otra cuenta) o haya bajado mucho.
  apuntarCuotaClaude({ d7: 8, r7: t + 20 * H }, { fresh: true, now: t });
  assert.equal(cuotasSnapshot().claude!.d7, 8);
  apuntarCuotaClaude({ d7: 60, r7: t + 20 * H }, { now: t });
  apuntarCuotaClaude({ d7: 1, r7: t + 20 * H }, { fresh: true, now: t });
  assert.equal(cuotasSnapshot().claude!.d7, 1);
});

test('cuota de Claude: sale de la statusline de cada sesión, y solo es «de ahora» si ha habido una respuesta nueva', async () => {
  const { cuotasSnapshot, olvidarCuotaClaude } = await import('../src/cuotas.ts');
  const S = await import('../src/sessions.ts');
  olvidarCuotaClaude();
  const row: any = { id: 'cuota-1', project_id: null, parent_id: null, name: 'x', cwd: '/tmp', token: 't-cuota', tmux_name: 'x', created_at: 1,
    transcript_path: null, status: 'idle', model: null, mode: null, statusline: null, last_activity: 1, seen_at: 1, stopped_at: null, effort: null, archived: 0, sort: 0 };
  const s = new S.Session(row);
  const r7 = Math.floor(Date.now() / 1000) + 3600 * 80;
  const linea = (pct: number, ms: number) => ({ cost: { total_api_duration_ms: ms }, rate_limits: { seven_day: { used_percentage: pct, resets_at: r7 } } });
  S.statusline(s, linea(40, 100));
  S.statusline(s, linea(10, 100)); // repintado sin respuesta nueva
  assert.equal(cuotasSnapshot().claude!.d7, 40);
  S.statusline(s, linea(10, 250)); // respuesta nueva: la cuota ha bajado de verdad
  assert.equal(cuotasSnapshot().claude!.d7, 10);
  // Una sesión con clave de API no toca la cuota de la suscripción.
  const api = new S.Session({ ...row, id: 'cuota-2', token: 't-cuota-2', provider: 'openrouter' });
  S.statusline(api, linea(99, 1));
  assert.equal(cuotasSnapshot().claude!.d7, 10);
});
