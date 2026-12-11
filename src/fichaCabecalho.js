// src/fichaCabecalho.js
//
// Topo da ficha municipal: prefeito, regional do IDR e chefe regional, sempre
// à vista (fora dos grupos recolhíveis). Prefeito vem de municipios-info.json
// (público); regional e chefe vêm do bucket privado (indicadores e
// gerentes-idr.json), então o usuário externo vê só o prefeito.
//
// Sem DOM: datageoFicha.js escapa e monta o HTML.

import { gerenteDaRegional } from './data/gerentesIdr.js';

/**
 * Linhas [rótulo, valor] do topo da ficha, na ordem de exibição; linha sem
 * dado sai. `ind` = getIndicadores([ibge]); `gerentes` = getGerentes().
 */
export function linhasCabecalho({ info = null, ind = null, gerentes = null } = {}) {
  const linhas = [];
  if (info?.prefeito) linhas.push(['Prefeito', info.partido ? `${info.prefeito} (${info.partido})` : info.prefeito]);
  const regional = ind?.regionais?.length === 1 ? ind.regionais[0] : null;
  if (regional) {
    linhas.push(['Regional IDR', regional]);
    const chefe = gerenteDaRegional(gerentes, regional);
    if (chefe?.nome) linhas.push(['Chefe regional', chefe.nome]);
  }
  return linhas;
}
