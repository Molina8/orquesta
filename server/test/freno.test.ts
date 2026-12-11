import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nivelRam, aSalvar, puntosDe, cargarHistorial, guardarHistorial, RANGOS, type Point } from '../src/freno.ts';

const L = { frenoRam: 80, paradaRam: 93 };

test('nivelRam: libre, freno al 80 % y parada al 93 %', () => {
  assert.equal(nivelRam(50, 'libre', L), 'libre');
  assert.equal(nivelRam(79, 'libre', L), 'libre');
  assert.equal(nivelRam(80, 'libre', L), 'freno');
  assert.equal(nivelRam(92, 'libre', L), 'freno');
  assert.equal(nivelRam(93, 'libre', L), 'parada');
  assert.equal(nivelRam(99, 'freno', L), 'parada');
});

test('nivelRam: no va y viene por un punto (baja 5 por debajo para soltar)', () => {
  assert.equal(nivelRam(90, 'parada', L), 'parada', 'sigue parada hasta bajar del 88 %');
  assert.equal(nivelRam(87, 'parada', L), 'freno', 'al bajar de la parada queda el freno');
  assert.equal(nivelRam(77, 'freno', L), 'freno', 'el freno sigue hasta bajar del 75 %');
  assert.equal(nivelRam(77, 'parada', L), 'freno');
  assert.equal(nivelRam(74, 'freno', L), 'libre');
  assert.equal(nivelRam(60, 'parada', L), 'libre');
});

test('aSalvar: se queda la sesión tuya (no hija) que has mirado la última', () => {
  const ss = [
    { id: 'hija', parentId: 'dir', status: 'working', seenAt: 900 },
    { id: 'vieja', parentId: null, status: 'working', seenAt: 100 },
    { id: 'mia', parentId: null, status: 'needs_you', seenAt: 500 },
    { id: 'reposo', parentId: null, status: 'idle', seenAt: 999 },
  ];
  assert.equal(aSalvar(ss), 'mia');
  assert.equal(aSalvar(ss.filter((s) => s.parentId)), 'hija', 'si solo trabajan hijas, se salva una');
  assert.equal(aSalvar([{ id: 'reposo', parentId: null, status: 'idle', seenAt: 1 }]), null, 'nadie trabajando: nada que salvar');
});

const pt = (at: number, cpu = 10): Point => ({ at, cpu, ram: 50, load: 1, claude: 0 });

test('puntosDe: los rangos son 30 min, 2, 6, 12 y 24 horas', () => {
  assert.deepEqual(Object.keys(RANGOS), ['30m', '2h', '6h', '12h', '24h']);
});

test('puntosDe: cada rango recorta a su ventana y llega hasta ahora', () => {
  const now = 100 * 3600e3;
  const long = Array.from({ length: 1440 }, (_, i) => pt(now - (1440 - i) * 60e3)); // un punto por minuto, 24 h
  const short = Array.from({ length: 100 }, (_, i) => pt(now - (100 - i) * 3e3 + 3e3));
  for (const [r, ms] of Object.entries(RANGOS)) {
    const p = puntosDe(r as keyof typeof RANGOS, short, long, now);
    assert.ok(p[0].at >= now - ms, `${r} no pasa de su ventana`);
    assert.equal(p.at(-1)!.at, now, `${r} termina en el último dato`);
    for (let i = 1; i < p.length; i++) assert.ok(p[i].at > p[i - 1].at, `${r} va en orden`);
  }
  assert.ok(puntosDe('24h', short, long, now).length > 1400, '24 h usa la media por minuto de todo el día');
  assert.ok(puntosDe('2h', short, long, now).length >= 120);
});

test('puntosDe 30 min: tras reiniciar, completa con lo guardado antes del arranque', () => {
  const now = 10 * 3600e3;
  const long = Array.from({ length: 60 }, (_, i) => pt(now - (60 - i) * 60e3));
  const short = [pt(now - 6e3), pt(now - 3e3), pt(now)]; // acaba de arrancar
  const p = puntosDe('30m', short, long, now);
  assert.ok(p[0].at <= now - 29 * 60e3, 'enseña la media hora entera');
  assert.equal(p.filter((x) => x.at >= now - 6e3).length, 3, 'y lo fino del final');
});

test('el historial largo se guarda en disco y vuelve al arrancar (sin lo de hace más de 24 h)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'));
  const file = path.join(dir, 'monitor.json');
  const now = 50 * 3600e3;
  const long = [pt(now - 25 * 3600e3), pt(now - 23 * 3600e3), pt(now - 60e3)];
  guardarHistorial(file, long);
  assert.deepEqual(cargarHistorial(file, now).map((p) => p.at), [now - 23 * 3600e3, now - 60e3]);
  fs.writeFileSync(file, '{roto');
  assert.deepEqual(cargarHistorial(file, now), [], 'un archivo roto no tumba el servidor');
  assert.deepEqual(cargarHistorial(path.join(dir, 'no-existe.json'), now), []);
});
