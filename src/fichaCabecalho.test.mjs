import assert from 'node:assert/strict';
import test from 'node:test';
import { linhasCabecalho } from './fichaCabecalho.js';

const gerentes = {
  referencia: '11/2026',
  regionais: { 'Ponta Grossa': { nome: 'José da Conceição', cargo: 'Gerente Regional' } },
};

test('prefeito, regional e chefe regional, nessa ordem', () => {
  const linhas = linhasCabecalho({
    info: { prefeito: 'Maria Antônia', partido: 'PSD' },
    ind: { n: 1, regionais: ['Ponta Grossa'] },
    gerentes,
  });
  assert.deepEqual(linhas, [
    ['Prefeito', 'Maria Antônia (PSD)'],
    ['Regional IDR', 'Ponta Grossa'],
    ['Chefe regional', 'José da Conceição'],
  ]);
});

test('acha o chefe sem diferenciar acento e caixa', () => {
  const linhas = linhasCabecalho({ ind: { regionais: ['PONTA GROSSA'] }, gerentes });
  assert.deepEqual(linhas.at(-1), ['Chefe regional', 'José da Conceição']);
});

test('externo (sem bucket privado) vê só o prefeito', () => {
  assert.deepEqual(
    linhasCabecalho({ info: { prefeito: 'João', partido: '' }, ind: null, gerentes: null }),
    [['Prefeito', 'João']],
  );
});

test('regional sem chefe cadastrado mostra só a regional', () => {
  assert.deepEqual(linhasCabecalho({ ind: { regionais: ['Cascavel'] }, gerentes }), [['Regional IDR', 'Cascavel']]);
});

test('sem dado nenhum, nenhuma linha', () => {
  assert.deepEqual(linhasCabecalho(), []);
  assert.deepEqual(linhasCabecalho({ ind: { regionais: ['A', 'B'] } }), []);
});
