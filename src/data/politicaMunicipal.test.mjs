import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { prefeitosPorPartido, resumoCamaras } from './politicaMunicipal.js';

const DADOS = {
  fonte: 'TSE',
  nota: 'eleitos',
  municipios: {
    1: { vagas: 3, vereadores: [{ nome: 'Ana', partido: 'PL', votos: 300 }, { nome: 'Bia', partido: 'PSD', votos: 200 }, { nome: 'Caio', partido: 'PL', votos: 100 }] },
    2: { vagas: 2, vereadores: [{ nome: 'Duda', partido: 'PSD', votos: 50 }, { nome: 'Eli', partido: 'MDB', votos: 40 }] },
  },
};

test('câmara de um município: lista dos eleitos e bancada por partido', () => {
  const r = resumoCamaras(DADOS, ['1']);
  assert.equal(r.total, 3);
  assert.equal(r.vagas, 3);
  assert.deepEqual(r.vereadores.map((v) => v.nome), ['Ana', 'Bia', 'Caio']);
  assert.deepEqual(r.porPartido, [['PL', 2], ['PSD', 1]]);
});

test('vários municípios: só a bancada somada, sem lista; empate em ordem alfabética', () => {
  const r = resumoCamaras(DADOS, ['1', '2', '999']);
  assert.equal(r.vereadores, undefined);
  assert.equal(r.municipios, 2);
  assert.equal(r.total, 5);
  assert.deepEqual(r.porPartido, [['PL', 2], ['PSD', 2], ['MDB', 1]]);
});

test('sem dado: null', () => {
  assert.equal(resumoCamaras(null, ['1']), null);
  assert.equal(resumoCamaras(DADOS, ['999']), null);
});

test('prefeitos por partido: conta, ordena e informa município sem prefeito', () => {
  const info = { 1: { prefeito: 'A', partido: 'PSD' }, 2: { prefeito: 'B', partido: 'PL' }, 3: { prefeito: 'C', partido: 'PSD' }, 4: {} };
  assert.deepEqual(prefeitosPorPartido(info, ['1', '2', '3', '4']), { total: 3, semDado: 1, porPartido: [['PSD', 2], ['PL', 1]] });
  assert.equal(prefeitosPorPartido(info, ['4']), null);
});

const ARQ = new URL('../../public/data/camaras-municipais-pr.json', import.meta.url);
test('arquivo real: 399 câmaras, eleitos = vagas, sem campo pessoal além de nome de urna', { skip: !existsSync(ARQ) }, () => {
  const d = JSON.parse(readFileSync(ARQ, 'utf8'));
  const cams = Object.entries(d.municipios);
  assert.equal(cams.length, 399);
  for (const [ibge, c] of cams) {
    assert.match(ibge, /^41\d{5}$/);
    assert.equal(c.vereadores.length, c.vagas, `câmara ${ibge}`);
    for (const v of c.vereadores) assert.deepEqual(Object.keys(v).sort(), ['nome', 'partido', 'situacao', 'votos']);
  }
  // Curitiba tem 38 cadeiras.
  assert.equal(d.municipios['4106902'].vagas, 38);
});

import { somarSerie } from './vbpSerie.js';

test('série do VBP: soma os municípios ano a ano; sem dado, null', () => {
  const d = { anos: [2024, 2025], fonte: 'SEAB', municipios: { 1: [10, 20], 2: [1, 2] } };
  assert.deepEqual(somarSerie(d, ['1', '2', '9']), { anos: [2024, 2025], valores: [11, 22], fonte: 'SEAB' });
  assert.equal(somarSerie(d, ['9']), null);
  assert.equal(somarSerie(null, ['1']), null);
});

test('resumoSecretarios: município, estado e regional', async () => {
  const { resumoSecretarios } = await import('./politicaMunicipal.js');
  const d = { municipios: { 1: [{ secretaria: 'Secretaria da Saúde', nome: 'Fulana', mes: 9 }] }, estado: [{ cargo: 'Secretário de Estado da Fazenda - SEFA', nome: 'X' }] };
  assert.equal(resumoSecretarios(d, ['1']).lista.length, 1);
  assert.equal(resumoSecretarios(d, ['2']).lista, null);
  assert.equal(resumoSecretarios(d, ['1', '2', '3'], 3).tipo, 'estado');
  assert.equal(resumoSecretarios(d, ['1', '2'], 3), null);
});
