// src/fichaGrupos.js
//
// Grupos recolhíveis das fichas municipal e regional, na ordem de leitura do
// secretário da agricultura e meio ambiente: produção, ambiente e riscos,
// água primeiro (abertos; dengue entra em riscos); clima, IDR, social e
// noticiário depois (fechados).
// Cada nome é uma chave (builder) de SECTIONS em datageoFicha.js; a ordem
// dentro do grupo é a de exibição. Builder fora de todo grupo cai em "Outras
// informações" (nada some sem aviso; o teste confere a cobertura).
//
// Sem DOM: datageoFicha.js monta os cabeçalhos e guarda as escolhas do usuário.

export const GRUPOS = Object.freeze([
  {
    id: 'producao', titulo: 'Produção agropecuária', aberto: true,
    secoes: ['economia', 'fundiaria', 'moduloFiscal', 'caf', 'exploracoesPecuarias', 'susaf', 'coletoresEsporos'],
  },
  {
    id: 'ambiente', titulo: 'Meio ambiente e riscos', aberto: true,
    secoes: ['queimadasInpe', 'ambiente', 'risco', 'saude', 'licenciamento', 'usoSolo', 'ar', 'incidentes'],
  },
  {
    id: 'agua', titulo: 'Água', aberto: true,
    secoes: ['outorgas', 'hidro', 'vigiagua', 'hidrografia', 'fontesProtegidas'],
  },
  { id: 'clima', titulo: 'Clima e relevo', aberto: false, secoes: ['clima', 'climaHistorico', 'relevo'] },
  { id: 'idr', titulo: 'IDR e assistência técnica', aberto: false, secoes: ['territorio', 'getec', 'ursGetec', 'extensionistas'] },
  { id: 'social', titulo: 'População, proteção social e segurança', aberto: false, secoes: ['demografia', 'protecaoSocial', 'seguranca'] },
  { id: 'noticias', titulo: 'Noticiário', aberto: false, secoes: ['noticias'] },
]);

const OUTROS = Object.freeze({ id: 'outros', titulo: 'Outras informações', aberto: false, secoes: [] });

/**
 * Grupo aberto? `escolhas` guarda só o que o usuário mudou ({id: true|false});
 * grupo sem escolha segue o padrão, inclusive grupo novo ou padrão alterado.
 */
export const grupoAberto = (grupo, escolhas) => (typeof escolhas?.[grupo.id] === 'boolean' ? escolhas[grupo.id] : grupo.aberto);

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
    if (html.length) grupos.push({ id: g.id, titulo: g.titulo, aberto: grupoAberto(g, escolhas), secoes: html });
  }
  const resto = secoes.filter((s) => !usados.has(s.nome)).map((s) => s.html);
  if (resto.length) grupos.push({ id: OUTROS.id, titulo: OUTROS.titulo, aberto: grupoAberto(OUTROS, escolhas), secoes: resto });
  return grupos;
}

const SECAO = /^<section class="fx-section"><h3>([\s\S]*?)<\/h3>([\s\S]*)<\/section>$/;

/**
 * Título da seção vira botão que recolhe o conteúdo. `html` é o que o builder
 * devolve (`section()` de datageoFicha/Caf/Getec, título já escapado); fora
 * desse formato volta intacto. `nome` é a chave do builder (\w+).
 */
export function secaoRecolhivel(nome, html, aberta = true) {
  const m = SECAO.exec(html);
  if (!m) return html;
  const corpo = `fx-secao-${nome}`;
  return `<section class="fx-section${aberta ? '' : ' is-collapsed'}" data-secao="${nome}">` +
    `<h3><button type="button" class="fx-secao-header" aria-expanded="${aberta}" aria-controls="${corpo}">${m[1]}</button></h3>` +
    `<div class="fx-secao-corpo" id="${corpo}"${aberta ? '' : ' hidden'}>${m[2]}</div></section>`;
}
