import assert from 'node:assert/strict';
import test from 'node:test';
import { linhasCabecalho } from './fichaCabecalho.js';

const gerentes = {
  referencia: '11/2026',
  regionais: { 'Ponta Grossa': { nome: 'José da Conceição', cargo: 'Gerente Regional' } },
};
const unidades = {
  features: [
    { properties: { tipo: 'ume', regional: 'Ponta Grossa', nome: 'UME Castro', telefone: '(42) 1111-1111' } },
    { properties: { tipo: 'regional', regional: 'Ponta Grossa', nome: 'Regional Ponta Grossa', endereco: 'Rua A, 1', telefone: '(42) 2222-2222', email: 'pg@idr.pr.gov.br' } },
  ],
};
const chefias = {
  seab: {
    municipios: { 4119905: 'Ponta Grossa', 4106902: 'Curitiba' },
    nucleos: {
      'Ponta Grossa': { chefe: 'Marcelo Hupalo', interino: false, email: 'mh@seab.pr.gov.br', telefoneChefe: null, telefone: '(42) 2102-2744', endereco: 'Rua Nestor Guimarães, 166' },
      Curitiba: { chefe: 'Dail de Oliveira', interino: true, email: null, telefoneChefe: null, telefone: null, endereco: null },
    },
  },
  adapar: {
    municipios: {
      4119905: { regional: 'Ponta Grossa', local: { nome: 'Ponta Grossa', telefone: '(42) 2102-2712', email: 'adaparpgo@adapar.pr.gov.br' } },
      4104204: { regional: 'Ponta Grossa', local: { nome: 'Castro', telefone: '(42) 3232-0000', email: 'adaparcas@adapar.pr.gov.br' } },
      4119608: { regional: 'Pitanga', local: null },
    },
    regionais: {
      'Ponta Grossa': { chefe: 'Luiz Antônio Scheuer', cargo: 'Chefe de Escritório Regional', endereco: 'Rua Nestor Guimarães, 166', telefone: '(42) 2102-2744', email: null },
      Pitanga: { chefe: null, cargo: 'Chefe de Escritório Regional', endereco: 'Rua Tomaz Ribeiro, 336', telefone: '(42) 3646-3188', email: null },
    },
  },
};

const resumo = (linhas) => linhas.map((l) => [l.rotulo, l.valor, l.chefe?.nome ?? null]);
const contato = (l) => Object.fromEntries(l.chefe.contato);

test('prefeito, IDR, SEAB e ADAPAR, nessa ordem, com o chefe de cada um', () => {
  const linhas = linhasCabecalho({
    ibge: '4119905', info: { prefeito: 'Maria Antônia', partido: 'PSD' },
    ind: { n: 1, regionais: ['Ponta Grossa'] }, gerentes, chefias, unidades,
  });
  assert.deepEqual(resumo(linhas), [
    ['Prefeito', 'Maria Antônia (PSD)', null],
    ['Regional IDR', 'Ponta Grossa', 'José da Conceição'],
    ['Núcleo SEAB', 'Ponta Grossa', 'Marcelo Hupalo'],
    ['Regional ADAPAR', 'Ponta Grossa', 'Luiz Antônio Scheuer'],
  ]);
  assert.deepEqual(contato(linhas[1]), { Endereço: 'Rua A, 1', Telefone: '(42) 2222-2222', 'E-mail': 'pg@idr.pr.gov.br' });
  assert.equal(contato(linhas[3])['E-mail'], 'adaparpgo@adapar.pr.gov.br'); // local na mesma cidade do regional
  assert.equal(contato(linhas[3])['Escritório local'], undefined);
  assert.deepEqual(contato(linhas[2]), { 'E-mail': 'mh@seab.pr.gov.br', 'Telefone do núcleo': '(42) 2102-2744', Endereço: 'Rua Nestor Guimarães, 166' });
});

test('ADAPAR: escritório local diferente do regional entra no contato', () => {
  const [adp] = linhasCabecalho({ ibge: '4104204', chefias });
  assert.equal(adp.rotulo, 'Regional ADAPAR');
  assert.equal(contato(adp)['Escritório local'], 'Castro');
  assert.equal(contato(adp)['E-mail local'], 'adaparcas@adapar.pr.gov.br');
  assert.equal(contato(adp)['E-mail'], undefined); // regional sem e-mail: não repete o do local
});

test('ADAPAR sem chefe no site: "chefia a definir", com o contato do escritório', () => {
  const [adp] = linhasCabecalho({ ibge: '4119608', chefias });
  assert.equal(adp.chefe.nome, 'chefia a definir');
  assert.equal(contato(adp).Telefone, '(42) 3646-3188');
});

test('SEAB: chefe interino marcado; sem contato, a lista fica vazia (nome sem destaque)', () => {
  const [seab] = linhasCabecalho({ ibge: '4106902', chefias });
  assert.equal(seab.chefe.nome, 'Dail de Oliveira (interino)');
  assert.deepEqual(seab.chefe.contato, []);
});

test('externo (sem bucket privado) vê prefeito, SEAB e ADAPAR, sem a linha do IDR', () => {
  const linhas = linhasCabecalho({ ibge: '4119905', info: { prefeito: 'João', partido: '' }, chefias });
  assert.deepEqual(linhas.map((l) => l.rotulo), ['Prefeito', 'Núcleo SEAB', 'Regional ADAPAR']);
  assert.equal(linhas[0].valor, 'João');
});

test('IDR: regional sem gerente cadastrado mostra só a regional; acha o gerente sem acento e caixa', () => {
  assert.deepEqual(resumo(linhasCabecalho({ ind: { regionais: ['Cascavel'] }, gerentes })), [['Regional IDR', 'Cascavel', null]]);
  const [idr] = linhasCabecalho({ ind: { regionais: ['PONTA GROSSA'] }, gerentes, unidades });
  assert.equal(idr.chefe.nome, 'José da Conceição');
  assert.equal(contato(idr).Telefone, '(42) 2222-2222');
});

test('IDR: nome do gerente em maiúsculas (RH) sai em formato de nome próprio', () => {
  const ger = { regionais: { Curitiba: { nome: 'JULIANO DE LIMA SOUZA' } } };
  const [idr] = linhasCabecalho({ ind: { regionais: ['Curitiba'] }, gerentes: ger });
  assert.equal(idr.chefe.nome, 'Juliano de Lima Souza');
});

test('sem dado nenhum, nenhuma linha', () => {
  assert.deepEqual(linhasCabecalho(), []);
  assert.deepEqual(linhasCabecalho({ ind: { regionais: ['A', 'B'] } }), []);
});
