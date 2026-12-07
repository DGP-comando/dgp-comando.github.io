import test from 'node:test';
import assert from 'node:assert/strict';
import { chaveNome, csvObjetos, numeroBr, parseCsv, porMunicipio, porPrefixo, quantis, seriePorMunicipio } from './ipardesParse.js';
import { agregar, posicoes, resumirIpardes } from './ipardes.js';

test('CSV do Tableau: aspas, vírgula dentro de aspas, CRLF, BOM e acentos (ã, ç, é)', () => {
  const csv = '﻿Ano,Município,Valor,Variável\r\n2024,São José,"1.001.174,451","PIB (R$ 1.000,00)"\r\n2024,"Foz do Iguaçu","...",Pé\r\n';
  assert.deepEqual(parseCsv(csv)[1], ['2024', 'São José', '1.001.174,451', 'PIB (R$ 1.000,00)']);
  const objs = csvObjetos(csv);
  assert.equal(objs[1]['Município'], 'Foz do Iguaçu');
  assert.equal(objs[1]['Variável'], 'Pé');
});

test('número pt-BR e marcadores de ausência', () => {
  assert.equal(numeroBr('1.001.174,451'), 1001174.451);
  assert.equal(numeroBr('0,6357'), 0.6357);
  assert.equal(numeroBr('12'), 12);
  for (const x of ['-', '...', 'X', '', null, undefined]) assert.equal(numeroBr(x), null);
});

test('chave de nome ignora acento, caixa e apóstrofo', () => {
  assert.equal(chaveNome("Diamante D'Oeste"), chaveNome('diamante d oeste'));
  assert.equal(chaveNome('São João do Ivaí'), 'sao joao do ivai');
});

test('porMunicipio: último valor não nulo por variável; estado à parte; nome sem código listado', () => {
  const linhas = csvObjetos([
    'Ano,Assunto,Município/Estado,Região a que Pertence,Valores de campo da tabela dinâmica,Variável',
    '2021,PIB,Abatiá,RGI,"10,5",VAB Agro',
    '2023,PIB,Abatiá,RGI,...,VAB Agro',
    '2023,PIB,Abatiá,RGI,"297.166,248",PIB total',
    '2023,PIB,Estado do Paraná,-,"670.919.162,182",PIB total',
    '2023,PIB,Cidade Inexistente,RGI,1,PIB total',
  ].join('\n'));
  const r = porMunicipio(linhas, (n) => ({ Abatiá: '4100103' })[n] ?? null);
  assert.deepEqual(r.porIbge['4100103']['VAB Agro'], { ano: 2021, v: 10.5 });
  assert.deepEqual(r.porIbge['4100103']['PIB total'], { ano: 2023, v: 297166.248 });
  assert.equal(r.estado['PIB total'].v, 670919162.182);
  assert.deepEqual(r.semCodigo, ['Cidade Inexistente']);
  assert.deepEqual(porPrefixo(r.porIbge['4100103'], 'PIB'), { ano: 2023, v: 297166.248 });
});

test('aba com a medida no cabeçalho (sem coluna Variável) e série por ano', () => {
  const linhas = csvObjetos('Ano,Assunto,Município/Estado,"FPM (R$ 1,00)",Região a que Pertence\n2025,FPM,Abatiá,"15.155.165,40",RGI\n2024,FPM,Abatiá,"14.000.000,00",RGI');
  const r = porMunicipio(linhas, () => '4100103');
  assert.deepEqual(r.porIbge['4100103']['FPM (R$ 1,00)'], { ano: 2025, v: 15155165.4 });
  assert.deepEqual(seriePorMunicipio(linhas, () => '4100103')['4100103']['FPM (R$ 1,00)'], { 2024: 14000000, 2025: 15155165.4 });
});

test('quantis: quebras crescentes, sem repetidas, ignorando não finitos', () => {
  assert.deepEqual(quantis([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5), [3, 5, 7, 9]);
  assert.deepEqual(quantis([1, 1, 1, null, NaN], 5), [1]);
  assert.deepEqual(quantis([], 5), []);
});

const MUNIS = {
  1: { ipdm: { geral: 0.8 }, pib: { ano: 2023, total: 100, pc: 50000, agro: 10, vab: 90, anoVab: 2021 }, saude: { mortInfantil: 5 }, projecao: { 2025: 100, 2050: 80 } },
  2: { ipdm: { geral: 0.6 }, pib: { ano: 2023, total: 300, pc: 30000, agro: 30, vab: 270, anoVab: 2021 }, saude: { mortInfantil: 15 }, projecao: { 2025: 200, 2050: 220 } },
  3: { ipdm: { geral: 0.7 }, saude: { mortInfantil: 0 } },
};

test('posições: maior é melhor no IPDM, menor é melhor na mortalidade infantil', () => {
  const p = posicoes(MUNIS, '3');
  assert.deepEqual(p.ipdm, { pos: 2, n: 3 });
  assert.deepEqual(p.mortInfantil, { pos: 1, n: 3 });
  assert.equal(p.pibPc, undefined); // sem dado não tem posição
  assert.deepEqual(posicoes(MUNIS, '1').pibPc, { pos: 1, n: 2 });
});

test('ficha regional soma o aditivo e deixa os índices de fora', () => {
  const r = resumirIpardes({ municipios: MUNIS }, ['1', '2', '3']);
  assert.equal(r.n, 3);
  assert.equal(r.m.pib.total, 400);
  assert.equal(r.m.pib.agro, 40);
  assert.deepEqual(r.m.projecao, { 2025: 300, 2050: 300 });
  assert.equal(r.m.ipdm, undefined);
  assert.deepEqual(r.pos, {});
  assert.equal(resumirIpardes({ municipios: MUNIS }, ['999']), null);
  assert.equal(resumirIpardes(null, ['1']), null);
  assert.equal(resumirIpardes({ municipios: MUNIS }, ['1']).m, MUNIS[1]);
  assert.deepEqual(agregar([]), {});
});
