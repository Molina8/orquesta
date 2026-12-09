import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer } from '../src/actualizaciones.ts';

test('isNewer compara versiones semánticas', () => {
  assert.equal(isNewer('1.3.1', '1.3.0'), true);
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('2.0.0', '1.99.99'), true);
  assert.equal(isNewer('1.3.0', '1.3.0'), false);
  assert.equal(isNewer('1.2.9', '1.3.0'), false);
  assert.equal(isNewer('v1.4.0', '1.3.0'), true);
});
