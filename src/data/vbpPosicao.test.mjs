import assert from 'node:assert/strict';
import test from 'node:test';
import { posicaoVbp } from './vbpPosicao.js';

const mun = (valB, areaKm2) => ({ vbp: { valB }, areaKm2 });
// VBP/ha: 1 → 100, 2 → 50, 3 → 400, 4 → 10
const info = {
  1: mun(1_000_000, 100),
  2: mun(3_000_000, 600),
  3: mun(800_000, 20),
  4: mun(5_000_000, 5000),
  5: { prefeito: 'sem VBP' },
};
const regionais = { 1: 'Cascavel', 2: 'Cascavel', 3: 'Cascavel', 4: 'Toledo', 5: 'Cascavel' };

test('ranqueia VBP e VBP/ha na regional e no estado', () => {
  const r = posicaoVbp(info, regionais, '1');
  assert.deepEqual(r.estado.vbp, { pos: 3, n: 4 });
  assert.deepEqual(r.estado.ha, { pos: 2, n: 4 });
  assert.equal(r.regiao.nome, 'Cascavel');
  assert.deepEqual(r.regiao.vbp, { pos: 2, n: 3 });
  assert.deepEqual(r.regiao.ha, { pos: 2, n: 3 });
});

test('médias de VBP/ha são a soma do VBP sobre a soma da área', () => {
  const r = posicaoVbp(info, regionais, '1');
  // regional: 4,8 mi / 720 km² (72.000 ha)
  assert.equal(Math.round(r.regiao.mediaHa * 100) / 100, 66.67);
  // estado: 9,8 mi / 5720 km² (572.000 ha)
  assert.equal(Math.round(r.estado.mediaHa * 100) / 100, 17.13);
});

test('sem regional conhecida devolve só o estado', () => {
  const r = posicaoVbp(info, {}, '4');
  assert.deepEqual(r.estado.vbp, { pos: 1, n: 4 });
  assert.equal(r.regiao, null);
});

test('município sem VBP devolve null', () => {
  assert.equal(posicaoVbp(info, regionais, '5'), null);
  assert.equal(posicaoVbp(info, regionais, '999'), null);
  assert.equal(posicaoVbp(null, regionais, '1'), null);
});

test('município sem área fica fora do ranking de VBP/ha', () => {
  const r = posicaoVbp({ ...info, 6: mun(10, 0) }, regionais, '6');
  assert.deepEqual(r.estado.vbp, { pos: 5, n: 5 });
  assert.equal(r.estado.ha, null);
});
