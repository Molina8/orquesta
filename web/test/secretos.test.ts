import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraerSecreto, pareceSecreto } from '../src/util.ts';

// Claves de mentira, montadas a trozos para que el escáner de secretos de GitHub no las tome por reales.
const stripe = (modo: string, resto: string) => ['sk', modo, resto].join('_');

test('pareceSecreto: reconoce claves típicas pegadas en el chat', () => {
  assert.equal(pareceSecreto('usa esta: sk-proj-abcdefghijklmnopqrstuvwxyz123456'), 'OPENAI_API_KEY');
  assert.equal(pareceSecreto(stripe('live', '51AbCdEfGhIjKlMnOpQrStUv')), 'STRIPE_SECRET_KEY');
  assert.equal(pareceSecreto(['ghp', '0123456789abcdefghijABCDEFGHIJ012345'].join('_')), 'GITHUB_TOKEN');
  assert.equal(pareceSecreto('AKIA' + 'IOSFODNN7EXAMPLE'), 'AWS_ACCESS_KEY_ID');
  assert.equal(pareceSecreto('-----BEGIN OPENSSH PRIVATE KEY-----\nabc'), 'CLAVE_PRIVADA');
  assert.equal(pareceSecreto(['xoxb', '1234567890', 'abcdefghij'].join('-')), 'SLACK_TOKEN');
});

test('pareceSecreto: el texto normal no salta', () => {
  assert.equal(pareceSecreto('arregla el login, la clave sk está en el .env'), null);
  assert.equal(pareceSecreto('mira la tarea sk-123'), null);
  assert.equal(pareceSecreto(''), null);
});

test('extraerSecreto: devuelve el trozo exacto, para quitarlo del mensaje', () => {
  assert.deepEqual(extraerSecreto(`mi clave es ${stripe('test', '51AbCdEfGhIjKlMnOp')}, gracias`), { nombre: 'STRIPE_SECRET_KEY', valor: stripe('test', '51AbCdEfGhIjKlMnOp') });
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----';
  assert.equal(extraerSecreto(`toma:\n${pem}\ny ya`)!.valor, pem);
});

import { dondeConseguir } from '../src/util.ts';

test('dondeConseguir: una dirección se enseña corta y se puede pulsar', () => {
  assert.deepEqual(dondeConseguir('https://dashboard.stripe.com/test/apikeys'), { antes: '', url: 'https://dashboard.stripe.com/test/apikeys', texto: 'dashboard.stripe.com/test/apikeys', despues: '' });
  assert.deepEqual(dondeConseguir('https://www.github.com/settings/tokens/'), { antes: '', url: 'https://www.github.com/settings/tokens/', texto: 'github.com/settings/tokens', despues: '' });
});

test('dondeConseguir: la dirección dentro de una frase también se enlaza', () => {
  const d = dondeConseguir('En https://console.cloud.google.com/apis, apartado Credenciales');
  assert.equal(d.antes, 'En ');
  assert.equal(d.url, 'https://console.cloud.google.com/apis');
  assert.equal(d.texto, 'console.cloud.google.com/apis');
  assert.equal(d.despues, ', apartado Credenciales');
});

test('dondeConseguir: sin dirección (o sin https) queda como texto', () => {
  assert.deepEqual(dondeConseguir('Pídesela a tu administrador'), { antes: 'Pídesela a tu administrador', url: null, texto: '', despues: '' });
  assert.equal(dondeConseguir('http://inseguro.com/clave').url, null);
});
