import test from 'node:test';
import assert from 'node:assert/strict';
import { classeDe, COROPLETICOS, coropletico, REGIONALIZACOES, rotuloRegiao } from './ipardes.js';
import { REGIONALIZACOES as DO_COLETOR } from '../../../scripts/build_ipardes.mjs';
import { REGISTERED_LAYER_IDS } from '../../data/layerState.js';

const quadrado = (x) => ({ type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] });
const GEO = { features: [1, 2, 3, 4, 5, 6].map((i) => ({ properties: { CD_MUN: i, NM_MUN: `M${i}` }, geometry: quadrado(i) })) };

test('classe por quebras; sem dado = -1', () => {
  assert.equal(classeDe(1, [3, 5]), 0);
  assert.equal(classeDe(3, [3, 5]), 1);
  assert.equal(classeDe(9, [3, 5]), 2);
  assert.equal(classeDe(null, [3, 5]), -1);
});

test('coroplético: uma feição por município, legenda soma o total e marca "sem dado"', () => {
  const spec = { ler: (m) => m.x, fmt: (v) => String(v) };
  const municipios = { 1: { x: 1 }, 2: { x: 2 }, 3: { x: 3 }, 4: { x: 4 }, 5: { x: 5 } }; // 6 sem dado
  const r = coropletico(GEO, municipios, spec);
  assert.equal(r.features.length, 6);
  assert.equal(r.n, 5);
  assert.equal(r.legenda.reduce((s, l) => s + l.count, 0), 6);
  assert.equal(r.legenda.at(-1).label, 'sem dado');
  assert.equal(r.features[5].properties.c, -1);
  assert.equal(r.features[0].properties.CD_MUN, '1');
  // Classes crescentes com o valor.
  const cs = r.features.slice(0, 5).map((f) => f.properties.c);
  assert.deepEqual(cs, [...cs].sort((a, b) => a - b));
});

test('toda camada do IPARDES tem token no registro de estado e chave do coletor', () => {
  for (const c of COROPLETICOS) assert.ok(REGISTERED_LAYER_IDS.includes(`datageo-ipardes-${c.id}`), c.id);
  for (const r of REGIONALIZACOES) {
    assert.ok(REGISTERED_LAYER_IDS.includes(`datageo-reg-${r.chave}`), r.chave);
    assert.ok(DO_COLETOR[r.chave], `coletor sem a regionalização ${r.chave}`);
  }
  assert.equal(REGIONALIZACOES.length, Object.keys(DO_COLETOR).length);
});

test('rótulos curtos das regiões', () => {
  assert.equal(rotuloRegiao('rs', 'Regional de Saúde 18 - Cornélio Procópio'), 'RS 18 · Cornélio Procópio');
  assert.equal(rotuloRegiao('nre', 'Núcleo Regional de Educação 01 - Área Metropolitana Norte'), 'NRE 1 · Área Metropolitana Norte');
  assert.equal(rotuloRegiao('seab', 'Núcleo Regional de Agricultura - Cornélio Procópio'), 'Cornélio Procópio');
  assert.equal(rotuloRegiao('bacia', 'Bacia do Ribeira'), 'Ribeira');
});
