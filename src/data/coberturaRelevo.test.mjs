import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { somarCoberturaRelevo } from './coberturaRelevo.js';

const dados = {
  parametros: { antena_m: 35 },
  fonte: 'teste',
  municipios: {
    1: { km2: 100, '4G': [80, 40], '5G': [0, 0], pred4G: 50 },
    2: { km2: 300, '4G': [100, 80], '5G': [10, 8], pred4G: 90 },
  },
};

test('pondera pela área', () => {
  const r = somarCoberturaRelevo(dados, ['1', '2']);
  assert.equal(r.km2, 400);
  assert.equal(r.tec['4G'].nominal, 95);
  assert.equal(r.tec['4G'].relevo, 70);
  assert.equal(r.pred4G, 80);
});

test('um município e sem dado', () => {
  assert.equal(somarCoberturaRelevo(dados, ['1']).tec['4G'].relevo, 40);
  assert.equal(somarCoberturaRelevo(dados, ['9']), null);
  assert.equal(somarCoberturaRelevo(null, ['1']), null);
});

test('arquivo real: 399 municípios, relevo nunca acima do nominal', () => {
  const url = new URL('../../public/data/cobertura-relevo-pr.json', import.meta.url);
  if (!existsSync(url)) return;
  const d = JSON.parse(readFileSync(url, 'utf8'));
  assert.equal(Object.keys(d.municipios).length, 399);
  for (const r of Object.values(d.municipios)) {
    for (const t of ['2G', '3G', '4G', '5G']) assert.ok(r[t][1] <= r[t][0] + 1e-9);
  }
  const pr = somarCoberturaRelevo(d, Object.keys(d.municipios));
  assert.ok(Math.abs(pr.km2 - 199300) < 1500, `área ${pr.km2}`);
});
