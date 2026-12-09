import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_ICONS, glyphOf } from '../src/icons.tsx';

test('los emojis antiguos de proyecto se traducen a iconos de Lucide', () => {
  assert.equal(glyphOf('📸'), 'camera');
  assert.equal(glyphOf('🛒'), 'cart');
  assert.equal(glyphOf('⚙️'), 'settings');
});

test('los nombres nuevos se respetan y lo desconocido cae en carpeta', () => {
  assert.equal(glyphOf('rocket'), 'rocket');
  assert.equal(glyphOf('🦄'), 'folder');
  assert.equal(glyphOf(null), 'folder');
  for (const n of PROJECT_ICONS) assert.equal(glyphOf(n), n);
});
