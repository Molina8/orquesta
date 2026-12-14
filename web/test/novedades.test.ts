import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limpiarNovedades } from '../src/util.ts';

test('novedades: sin las firmas de la pull request y con los saltos normalizados', () => {
  const md = '## Arreglos (#27)\r\n\r\n- **Uno**\r\n\r\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\r\n\r\nCo-Authored-By: Claude <noreply@anthropic.com>\r\n';
  assert.equal(limpiarNovedades(md), '## Arreglos (#27)\n\n- **Uno**');
  assert.equal(limpiarNovedades(''), '');
  assert.equal(limpiarNovedades(undefined), '');
});
