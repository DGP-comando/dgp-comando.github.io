import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { somarPopulacao, somarResumos } from './resumosCamadas.js';

const DADOS = {
  fontes: { arm: 'CONAB' },
  areaKm2: { 1: 100, 2: 50, 3: 10 },
  municipios: {
    1: { arm: { n: 2, t: 1000 }, umi: { s: 40, c: 2, seco: 1 }, chuva: { s: 20, c: 2 } },
    2: { arm: { n: 1, t: 500, coop: 1 }, umi: { s: 90, c: 1 } },
  },
};

test('soma blocos e área; município sem bloco ainda conta na área', () => {
  const r = somarResumos(DADOS, ['1', '2', '3', '999']);
  assert.equal(r.municipios, 3);
  assert.equal(r.areaKm2, 160);
  assert.deepEqual(r.blocos.arm, { n: 3, t: 1500, coop: 1 });
});

test('médias ponderadas por célula: umidade e chuva', () => {
  const r = somarResumos(DADOS, ['1', '2']);
  assert.equal(r.umidade.pctl, (40 + 90) / 3);
  assert.equal(Math.round(r.umidade.pctSeco), 33);
  assert.equal(r.chuva.anom, 10);
  assert.equal(somarResumos(DADOS, ['3']).umidade, null);
});

test('sem dado: null', () => {
  assert.equal(somarResumos(null, ['1']), null);
  assert.equal(somarResumos(DADOS, ['999']), null);
});

test('somarPopulacao: soma no mesmo ano, recusa anos diferentes, taxa fica de fora', () => {
  const r = somarPopulacao([
    { pop: { ano: '2025', valor: 10 }, nascidos: { ano: '2024', valor: 1 }, seguranca: { ano: 2022, vitimas: 2, vitimasPrev: 3, taxa100k: 9 } },
    { pop: { ano: '2025', valor: 20 }, nascidos: { ano: '2023', valor: 1 }, seguranca: { ano: 2022, vitimas: 1, vitimasPrev: 1 } },
  ]);
  assert.deepEqual(r.pop, { ano: '2025', valor: 30 });
  assert.equal(r.nascidos, null);
  assert.deepEqual(r.seguranca, { ano: 2022, vitimas: 3, vitimasPrev: 4, taxa100k: null });
});

const ARQ = new URL('../../public/data/resumos-camadas-pr.json', import.meta.url);
test('arquivo real: 399 municípios, totais coerentes com as fontes', { skip: !existsSync(ARQ) }, () => {
  const d = JSON.parse(readFileSync(ARQ, 'utf8'));
  assert.equal(Object.keys(d.areaKm2).length, 399);
  const r = somarResumos(d, Object.keys(d.areaKm2));
  // Área do PR ~199 mil km²; armazéns e pivôs batem com os arquivos de origem.
  assert.ok(Math.abs(r.areaKm2 - 199_300) < 2_000, `área ${r.areaKm2}`);
  assert.equal(r.blocos.arm.n, 2593);
  assert.equal(r.blocos.piv.n, 302);
  assert.ok(r.umidade.pctl >= 0 && r.umidade.pctl <= 100);
  // Nenhum campo de texto: só números (nada de nome de pessoa).
  for (const m of Object.values(d.municipios)) for (const b of Object.values(m)) for (const v of Object.values(b)) assert.equal(typeof v, 'number');
});
