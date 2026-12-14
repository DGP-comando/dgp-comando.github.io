// src/fichaGrupos.js
//
// Grupos recolhíveis das fichas municipal e regional, na ordem de leitura do
// secretário da agricultura e meio ambiente: produção, ambiente e riscos
// (com dengue), água, clima, IDR, social e noticiário. Grupos e seções
// começam fechados; vale a última escolha do usuário.
// Cada nome é uma chave (builder) de SECTIONS em datageoFicha.js; a ordem
// dentro do grupo é a de exibição. Builder fora de todo grupo cai em "Outras
// informações" (nada some sem aviso; o teste confere a cobertura).
//
// Sem DOM: datageoFicha.js monta os cabeçalhos e guarda as escolhas do usuário.

export const GRUPOS = Object.freeze([
  {
    id: 'producao', titulo: 'Produção agropecuária',
    secoes: ['economia', 'ipardesAgro', 'fundiaria', 'moduloFiscal', 'caf', 'exploracoesPecuarias', 'susaf', 'armazenagem', 'coletoresEsporos'],
  },
  {
    id: 'desenvolvimento', titulo: 'Economia e desenvolvimento',
    secoes: ['ipardesIpdm', 'ipardesPib', 'ipardesEmprego', 'ipardesFinancas', 'ipardesRegioes'],
  },
  {
    id: 'ambiente', titulo: 'Meio ambiente e riscos',
    secoes: ['queimadasInpe', 'ambiente', 'risco', 'saude', 'licenciamento', 'usoSolo', 'ar', 'incidentes'],
  },
  {
    id: 'agua', titulo: 'Água',
    secoes: ['outorgas', 'irrigacao', 'hidro', 'vigiagua', 'ipardesSaneamento', 'hidrografia', 'fontesProtegidas'],
  },
  { id: 'clima', titulo: 'Clima e relevo', secoes: ['agroclima', 'clima', 'climaHistorico', 'relevo'] },
  { id: 'idr', titulo: 'IDR e assistência técnica', secoes: ['territorio', 'getec', 'ursGetec', 'extensionistas'] },
  { id: 'social', titulo: 'População e indicadores sociais', secoes: ['demografia', 'ipardesProjecao', 'ipardesIdhm', 'ipardesSaude', 'ipardesEducacao', 'protecaoSocial', 'suas', 'comunidades', 'seguranca'] },
  { id: 'infra', titulo: 'Energia e conectividade', secoes: ['energia', 'conectividade'] },
  { id: 'politica', titulo: 'Prefeituras, secretariado e Câmaras', secoes: ['prefeitosPartido', 'secretarios', 'camara'] },
  { id: 'noticias', titulo: 'Noticiário', secoes: ['noticias'] },
]);

const OUTROS = Object.freeze({ id: 'outros', titulo: 'Outras informações', secoes: [] });

/** Aberto só se o usuário abriu por último (`escolhas` = {id: true|false}); padrão fechado. */
export const aberto = (escolhas, id) => escolhas?.[id] === true;

/**
 * Distribui as seções renderizadas ([{nome, html}], html já filtrado de null)
 * pelos grupos, na ordem dos grupos e das seções. Grupos vazios saem.
 * @returns {Array<{id: string, titulo: string, aberto: boolean, secoes: string[]}>}
 */
export function agruparSecoes(secoes, escolhas = null) {
  const porNome = new Map(secoes.map((s) => [s.nome, s.html]));
  const usados = new Set();
  const grupos = [];
  for (const g of GRUPOS) {
    const html = g.secoes.filter((n) => porNome.has(n)).map((n) => {
      usados.add(n);
      return porNome.get(n);
    });
    if (html.length) grupos.push({ id: g.id, titulo: g.titulo, aberto: aberto(escolhas, g.id), secoes: html });
  }
  const resto = secoes.filter((s) => !usados.has(s.nome)).map((s) => s.html);
  if (resto.length) grupos.push({ id: OUTROS.id, titulo: OUTROS.titulo, aberto: aberto(escolhas, OUTROS.id), secoes: resto });
  return grupos;
}

const SECAO = /^<section class="fx-section"><h3>([\s\S]*?)<\/h3>([\s\S]*)<\/section>$/;

/**
 * Título da seção vira botão que recolhe o conteúdo. `html` é o que o builder
 * devolve (`section()` de datageoFicha/Caf/Getec, título já escapado); fora
 * desse formato volta intacto. `nome` é a chave do builder (\w+).
 */
export function secaoRecolhivel(nome, html, aberta = false) {
  const m = SECAO.exec(html);
  if (!m) return html;
  const corpo = `fx-secao-${nome}`;
  return `<section class="fx-section${aberta ? '' : ' is-collapsed'}" data-secao="${nome}">` +
    `<h3><button type="button" class="fx-secao-header" aria-expanded="${aberta}" aria-controls="${corpo}">${m[1]}</button></h3>` +
    `<div class="fx-secao-corpo" id="${corpo}"${aberta ? '' : ' hidden'}>${m[2]}</div></section>`;
}
