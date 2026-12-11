import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nivelDe, suavizar, decidir, type SesionG, type Senales } from '../src/gestor.ts';

const GB = 2 ** 30, MIN = 60e3, H = 3600e3;
const SANA: Senales = { disponible: 50, psiSome10: 0, psiSome60: 0, psiFull10: 0, swapIn: 0 };
const ses = (id: string, o: Partial<SesionG> = {}): SesionG => ({
  id, nombre: id, estado: 'idle', viva: true, hija: false, vistaHace: 3 * H, quietaHace: 3 * H,
  ocupada: false, fijada: false, congelada: false, congeladaHace: 0, mem: 0.4 * GB, ...o,
});
const ctx = (disponible: number, o = {}) => ({ total: 16 * GB, disponible: disponible * 16 * GB / 100, modo: 'equilibrado' as const, desdeDescongelar: 10 * MIN, ...o });

test('nivelDe: la memoria disponible y la presión deciden el nivel', () => {
  assert.equal(nivelDe(SANA, 'equilibrado'), 'holgado');
  assert.equal(nivelDe({ ...SANA, disponible: 30 }, 'equilibrado'), 'normal');
  assert.equal(nivelDe({ ...SANA, disponible: 15 }, 'equilibrado'), 'tenso');
  assert.equal(nivelDe({ ...SANA, disponible: 5 }, 'equilibrado'), 'critico');
  assert.equal(nivelDe({ ...SANA, psiSome10: 25 }, 'equilibrado'), 'tenso', 'con mucha memoria libre, pero los programas esperando');
  assert.equal(nivelDe({ ...SANA, psiFull10: 20 }, 'equilibrado'), 'critico', 'todo parado esperando memoria');
  assert.equal(nivelDe({ ...SANA, swapIn: 40 }, 'equilibrado'), 'tenso', 'tirando del swap sin parar');
  assert.equal(nivelDe({ ...SANA, disponible: 22 }, 'prudente'), 'tenso', 'el modo prudente actúa antes');
  assert.equal(nivelDe({ ...SANA, disponible: 15 }, 'firme'), 'normal', 'y el firme, más tarde');
});

test('suavizar: sube al crítico al momento, al tenso tras 2 lecturas y baja tras 3', () => {
  let e = { nivel: 'normal' as const, candidato: 'normal' as const, racha: 0 } as ReturnType<typeof suavizar>;
  e = suavizar(e, 'critico'); assert.equal(e.nivel, 'critico');
  e = { nivel: 'normal', candidato: 'normal', racha: 0 };
  e = suavizar(e, 'tenso'); assert.equal(e.nivel, 'normal', 'un pico suelto no basta');
  e = suavizar(e, 'tenso'); assert.equal(e.nivel, 'tenso');
  e = suavizar(e, 'holgado'); e = suavizar(e, 'holgado'); assert.equal(e.nivel, 'tenso', 'baja despacio');
  e = suavizar(e, 'holgado'); assert.equal(e.nivel, 'holgado');
});

test('holgado: no toca nada', () => {
  assert.deepEqual(decidir('holgado', [ses('a', { quietaHace: 20 * H, vistaHace: 20 * H })], ctx(50)), []);
});

test('normal: duerme lo que lleva horas en reposo sin mirar, y respeta lo fijado, lo ocupado y lo visto', () => {
  const r = decidir('normal', [
    ses('vieja', { quietaHace: 5 * H, vistaHace: 5 * H }),
    ses('reciente', { quietaHace: 30 * MIN, vistaHace: 30 * MIN }),
    ses('fijada', { fijada: true }),
    ses('ocupada', { ocupada: true }),
    ses('trabajando', { estado: 'working' }),
  ], ctx(30));
  assert.deepEqual(r.map((a) => [a.tipo, a.id]), [['dormir', 'vieja']]);
});

test('tenso: duerme primero las que más ocupan hasta recuperar margen, sin tocar la que miras', () => {
  const r = decidir('tenso', [
    ses('pequeña', { mem: 0.2 * GB, quietaHace: 20 * MIN, vistaHace: 20 * MIN }),
    ses('grande', { mem: 2 * GB, quietaHace: 20 * MIN, vistaHace: 20 * MIN }),
    ses('mediana', { mem: 1 * GB, quietaHace: 20 * MIN, vistaHace: 20 * MIN }),
    ses('mirando', { mem: 3 * GB, quietaHace: 20 * MIN, vistaHace: 1 * MIN }),
  ], ctx(16)); // faltan ~1,3 GB para volver al 25 %
  assert.deepEqual(r.map((a) => a.id), ['grande'], 'con la grande basta');
  assert.ok(r[0].libera >= 2 * GB);
});

test('crítico: congela antes una hija que una tuya y nunca la tuya más reciente ni la que miras', () => {
  const r = decidir('critico', [
    ses('tuya-reciente', { estado: 'working', vistaHace: 8 * MIN, mem: 1 * GB }),
    ses('tuya-vieja', { estado: 'working', vistaHace: 2 * H, mem: 1 * GB }),
    ses('hija', { estado: 'working', hija: true, vistaHace: 3 * H, mem: 0.5 * GB }),
    ses('mirando', { estado: 'working', hija: true, vistaHace: 1 * MIN, mem: 3 * GB }),
  ], ctx(5));
  const congeladas = r.filter((a) => a.tipo === 'congelar').map((a) => a.id);
  assert.deepEqual(congeladas, ['hija']);
  assert.ok(!congeladas.includes('tuya-reciente') && !congeladas.includes('mirando'));
});

test('crítico: si sigue sin aire, la siguiente vuelta congela la tuya más antigua', () => {
  const r = decidir('critico', [
    ses('tuya-reciente', { estado: 'working', vistaHace: 8 * MIN }),
    ses('tuya-vieja', { estado: 'working', vistaHace: 2 * H }),
    ses('hija', { estado: 'working', hija: true, congelada: true, congeladaHace: 30e3 }),
  ], ctx(5));
  assert.deepEqual(r.filter((a) => a.tipo === 'congelar').map((a) => a.id), ['tuya-vieja']);
});

test('descongelar: al aflojar, de una en una, primero las tuyas, y solo si cabe', () => {
  const frozen = [
    ses('hija', { estado: 'working', hija: true, congelada: true, congeladaHace: 20 * MIN, mem: 1 * GB }),
    ses('tuya', { estado: 'working', congelada: true, congeladaHace: 5 * MIN, vistaHace: 30 * MIN, mem: 1 * GB }),
  ];
  assert.deepEqual(decidir('normal', frozen, ctx(30)).map((a) => [a.tipo, a.id]), [['descongelar', 'tuya']]);
  assert.deepEqual(decidir('normal', frozen, ctx(30, { desdeDescongelar: 20e3 })), [], 'espera a ver el efecto de la anterior');
  assert.deepEqual(decidir('normal', [ses('enorme', { estado: 'working', congelada: true, mem: 8 * GB })], ctx(28)), [], 'no cabe: sigue congelada');
  assert.equal(decidir('holgado', frozen, ctx(60)).length, 2, 'con mucho aire, dos a la vez');
  assert.deepEqual(decidir('tenso', frozen, ctx(16)).filter((a) => a.tipo === 'descongelar'), [], 'en tenso no se descongela');
});
