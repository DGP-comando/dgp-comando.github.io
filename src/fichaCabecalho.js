// src/fichaCabecalho.js
//
// Topo da ficha municipal, sempre à vista (fora dos grupos recolhíveis):
// prefeito e, para IDR, SEAB e ADAPAR, a regional do município e o chefe,
// com os contatos do escritório num tooltip no nome.
// Prefeito, SEAB e ADAPAR vêm de arquivos públicos; regional e chefe do IDR,
// do bucket privado (indicadores, gerentes-idr.json, unidades-idr-pr.geojson),
// então o usuário externo não vê a linha do IDR.
//
// Sem DOM: datageoFicha.js escapa e monta o HTML.

import { gerenteDaRegional } from './data/gerentesIdr.js';
import { escritorioRegionalIdr } from './data/chefiasOrgaos.js';
import { nomeProprio } from './data/queimadasInpe.js';

/** Pares [rótulo, valor] sem os vazios. */
const pares = (lista) => lista.filter(([, v]) => v != null && String(v).trim() !== '');

function linhaIdr(ind, gerentes, unidades) {
  const regional = ind?.regionais?.length === 1 ? ind.regionais[0] : null;
  if (!regional) return null;
  const ger = gerenteDaRegional(gerentes, regional);
  const esc = escritorioRegionalIdr(unidades, regional);
  return {
    rotulo: 'Regional IDR', valor: regional,
    chefe: ger?.nome ? {
      // A relação do RH vem em maiúsculas: "FLAVIA LEAO ALMEIDA SILVA" -> "Flavia Leao Almeida Silva".
      nome: nomeProprio(ger.nome), cargo: 'Gerente regional (chefe do escritório regional)',
      escritorio: esc?.nome ?? `Escritório Regional de ${regional}`,
      contato: pares([['Endereço', esc?.endereco], ['Telefone', esc?.telefone], ['E-mail', esc?.email]]),
      fonte: `RH do IDR${ger.referencia ? ` (${ger.referencia})` : ''}${esc ? ' · IDR, Endereços e Contatos' : ''}`,
    } : null,
  };
}

function linhaSeab(chefias, ibge) {
  const nome = chefias?.seab?.municipios?.[ibge];
  const n = nome ? chefias.seab.nucleos?.[nome] : null;
  if (!n) return null;
  return {
    rotulo: 'Núcleo SEAB', valor: nome,
    chefe: n.chefe ? {
      nome: n.interino ? `${n.chefe} (interino)` : n.chefe, cargo: 'Chefe do Núcleo Regional',
      escritorio: `Núcleo Regional da SEAB de ${nome}`,
      contato: pares([['E-mail', n.email], ['Telefone do chefe', n.telefoneChefe],
        ['Telefone do núcleo', n.telefone], ['Endereço', n.endereco]]),
      fonte: 'SEAB, página de Contatos e do núcleo',
    } : null,
  };
}

function linhaAdapar(chefias, ibge) {
  const m = chefias?.adapar?.municipios?.[ibge];
  const r = m ? chefias.adapar.regionais?.[m.regional] : null;
  if (!r) return null;
  const local = m.local && m.local.nome !== m.regional ? m.local : null;
  // O regional não publica e-mail; o escritório local da mesma cidade é o mesmo prédio.
  const email = r.email ?? (m.local && !local ? m.local.email : null);
  return {
    rotulo: 'Regional ADAPAR', valor: m.regional,
    chefe: {
      nome: r.chefe ?? 'chefia a definir', cargo: r.cargo ?? 'Chefe de Escritório Regional',
      escritorio: `Escritório Regional de ${m.regional}`,
      contato: pares([['Endereço', r.endereco], ['Telefone', r.telefone], ['E-mail', email],
        ['Escritório local', local?.nome], ['Telefone local', local?.telefone], ['E-mail local', local?.email]]),
      fonte: 'ADAPAR, página do escritório regional',
    },
  };
}

/**
 * Linhas do topo da ficha, na ordem de exibição; linha sem dado sai.
 * Cada uma: {rotulo, valor, chefe: {nome, cargo, escritorio, contato: [[k, v]], fonte} | null}.
 * `ind` = getIndicadores([ibge]); `gerentes` = getGerentes();
 * `chefias` = chefias-orgaos-pr.json; `unidades` = unidades-idr-pr.geojson.
 */
export function linhasCabecalho({ ibge = '', info = null, ind = null, gerentes = null, chefias = null, unidades = null } = {}) {
  const linhas = [];
  if (info?.prefeito) {
    linhas.push({ rotulo: 'Prefeito', valor: info.partido ? `${info.prefeito} (${info.partido})` : info.prefeito, chefe: null });
  }
  const cod = String(ibge);
  return [...linhas, linhaIdr(ind, gerentes, unidades), linhaSeab(chefias, cod), linhaAdapar(chefias, cod)].filter(Boolean);
}
