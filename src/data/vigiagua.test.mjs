import assert from 'node:assert/strict';
import test from 'node:test';
import { resumirVigiagua } from './vigiagua.js';

const dados = {
  fonte: 'MS', anoCadastro: 2026, vigilancia: { inicio: '2025-11-17', fim: '2026-11-17' },
  municipios: {
    1: {
      pop: { SAA: { n: 1, pop: 1000, rural: 10 }, SAI: { n: 3, pop: 30, rural: 30 } },
      captacao: { SAA: { sub: 2 }, SAI: { sub: 5 } },
      vig: { SAA: { amostras: 10, ec: [10, 0], cl: [10, 1] }, SAI: { amostras: 4, ec: [4, 3] } },
    },
    2: {
      pop: { SAA: { n: 2, pop: 500, rural: 0 } },
      captacao: { SAA: { sup: 1, sub: 1 } },
      vig: { SAA: { amostras: 5, ec: [5, 1], tu: [5, 2] } },
    },
  },
};

test('regional: soma população, captação e contagens de vigilância', () => {
  const r = resumirVigiagua(dados, ['1', 2]);
  assert.deepEqual(r.pop.SAA, { n: 3, pop: 1500, rural: 10 });
  assert.deepEqual(r.captacao, { sup: 1, sub: 8 });
  assert.equal(r.vig.SAA.amostras, 15);
  assert.deepEqual(r.vig.SAA.ec, [15, 1]);
  assert.deepEqual(r.vig.SAA.tu, [5, 2]);
  assert.deepEqual(r.vig.SAA.cl, [10, 1]);
  assert.deepEqual(r.vig.SAI.ec, [4, 3]);
});

test('sem dado: null', () => {
  assert.equal(resumirVigiagua(dados, ['9']), null);
  assert.equal(resumirVigiagua(null, ['1']), null);
});
