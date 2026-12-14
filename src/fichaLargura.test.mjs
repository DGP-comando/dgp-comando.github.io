import assert from 'node:assert/strict';
import test from 'node:test';
import { MIN, PADRAO, arrastar, atalhoAtivo, atalhos, maxima, prender, teclar } from './fichaLargura.js';

test('prender: mínimo, máximo pela janela e lixo vira o padrão', () => {
  assert.equal(prender(100, 1920), MIN);
  assert.equal(prender(5000, 1920), maxima(1920));
  assert.equal(prender('abc', 1920), PADRAO);
  assert.equal(prender(800.4, 1920), 800);
  // Janela menor que o mínimo: fica no mínimo, não negativo.
  assert.equal(prender(500, 200), MIN);
});

test('atalhos crescem e cabem na janela; o ativo é o mais próximo', () => {
  const a = atalhos(1920);
  assert.deepEqual(a.map((x) => x.id), ['compacta', 'ampla', 'painel']);
  assert.ok(a[0].largura < a[1].largura && a[1].largura < a[2].largura);
  for (const x of a) assert.ok(x.largura <= maxima(1920));
  assert.equal(atalhoAtivo(700, 1920), 'ampla');
  assert.equal(atalhoAtivo(360, 1920), 'compacta');
  assert.equal(atalhoAtivo(1500, 1920), 'painel');
});

test('arrastar a borda esquerda para a esquerda alarga', () => {
  assert.equal(arrastar(400, 1000, 900, 1920), 500);
  assert.equal(arrastar(400, 1000, 1200, 1920), MIN);
});

test('teclas: setas em passos de 40, Home/End nos extremos, outras ignoradas', () => {
  assert.equal(teclar(400, 'ArrowLeft', 1920), 440);
  assert.equal(teclar(400, 'ArrowRight', 1920), 360);
  assert.equal(teclar(400, 'Home', 1920), maxima(1920));
  assert.equal(teclar(400, 'End', 1920), MIN);
  assert.equal(teclar(400, 'a', 1920), null);
});

test('secoesLargas: só a muito alta, só com 2+ colunas', async () => {
  const { secoesLargas } = await import('./fichaLargura.js');
  assert.deepEqual(secoesLargas([200, 300, 250, 1400], 4), [false, false, false, true]);
  assert.deepEqual(secoesLargas([200, 300, 250, 1400], 1), [false, false, false, false]);
  assert.deepEqual(secoesLargas([100, 380], 3), [false, false]);
  assert.deepEqual(secoesLargas([500], 3), [false]);
});
