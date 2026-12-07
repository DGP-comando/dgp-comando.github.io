import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GRUPOS, agruparSecoes, secaoRecolhivel } from './fichaGrupos.js';

/** Chaves de SECTIONS lidas do fonte, sem importar a ficha (que puxa os módulos de camada e do navegador). */
function buildersDaFicha() {
  // SECTIONS da ficha + os blocos que ela espalha ("...IPARDES_SECTIONS", de datageoFichaIpardes.js).
  const blocos = [['./datageoFicha.js', 'const SECTIONS = {'], ['./datageoFichaIpardes.js', 'export const IPARDES_SECTIONS = {']];
  return blocos.flatMap(([arq, marca]) => {
    const fonte = readFileSync(new URL(arq, import.meta.url), 'utf8');
    const ini = fonte.indexOf(marca);
    assert.ok(ini >= 0, `${marca} não encontrado em ${arq}`);
    const bloco = fonte.slice(ini, fonte.indexOf('\n};', ini));
    return [...bloco.matchAll(/^ {2}(?:async )?(\w+)\s*(?:\(|:)/gm)].map((m) => m[1]);
  });
}

test('todo builder da ficha está em exatamente um grupo', () => {
  const builders = buildersDaFicha();
  assert.ok(builders.length > 30, `poucos builders lidos: ${builders.length}`);
  const nosGrupos = GRUPOS.flatMap((g) => g.secoes);
  assert.deepEqual([...nosGrupos].sort(), [...new Set(nosGrupos)].sort(), 'seção repetida em dois grupos');
  assert.deepEqual(builders.filter((b) => !nosGrupos.includes(b)), [], 'builder sem grupo');
  assert.deepEqual(nosGrupos.filter((n) => !builders.includes(n)), [], 'grupo cita builder inexistente');
});

test('ordem dos grupos e das seções; grupos vazios saem; tudo fechado por padrão', () => {
  const g = agruparSecoes([
    { nome: 'noticias', html: 'N' }, { nome: 'fundiaria', html: 'F' }, { nome: 'economia', html: 'E' }, { nome: 'clima', html: 'C' },
  ]);
  assert.deepEqual(g.map((x) => [x.id, x.aberto, x.secoes.join('')]), [
    ['producao', false, 'EF'], ['clima', false, 'C'], ['noticias', false, 'N'],
  ]);
});

test('escolha do usuário vence o padrão só no grupo escolhido; seção desconhecida vai para Outras informações', () => {
  const g = agruparSecoes(
    [{ nome: 'economia', html: 'E' }, { nome: 'outorgas', html: 'O' }, { nome: 'novidade', html: 'X' }],
    { producao: true, agua: false, outros: 'sim' },
  );
  assert.deepEqual(g.map((x) => [x.id, x.aberto]), [['producao', true], ['agua', false], ['outros', false]]);
});

test('título da seção recolhe o conteúdo; html fora do formato passa intacto', () => {
  const html = '<section class="fx-section"><h3>Focos de calor · INPE</h3><div>12 focos</div></section>';
  const aberta = secaoRecolhivel('queimadasInpe', html, true);
  assert.match(aberta, /<h3><button type="button" class="fx-secao-header" aria-expanded="true" aria-controls="fx-secao-queimadasInpe">Focos de calor · INPE<\/button><\/h3>/);
  assert.match(aberta, /<div class="fx-secao-corpo" id="fx-secao-queimadasInpe"><div>12 focos<\/div><\/div><\/section>$/);
  const fechada = secaoRecolhivel('queimadasInpe', html);
  assert.match(fechada, /class="fx-section is-collapsed"/);
  assert.match(fechada, /aria-expanded="false"/);
  assert.match(fechada, /id="fx-secao-queimadasInpe" hidden>/);
  assert.equal(secaoRecolhivel('x', '<div>outra coisa</div>'), '<div>outra coisa</div>');
});
