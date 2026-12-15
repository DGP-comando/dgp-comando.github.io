import test from 'node:test';
import assert from 'node:assert/strict';
import { ENDERECO_NOVO, avisarMudanca, destino, deveAvisar } from './avisoMudanca.js';

test('só avisa no endereço antigo', async () => {
  assert.equal(deveAvisar('dgp-comando.github.io'), true);
  assert.equal(deveAvisar(new URL(ENDERECO_NOVO).hostname), false);
  assert.equal(deveAvisar('localhost'), false);
  await avisarMudanca({ hostname: 'localhost' }); // resolve sem tocar no DOM
});

test('o link leva junto a busca e o hash de um link compartilhado', () => {
  assert.equal(destino(), ENDERECO_NOVO);
  assert.equal(destino({ search: '?a=1', hash: '#x' }), `${ENDERECO_NOVO}?a=1#x`);
});
