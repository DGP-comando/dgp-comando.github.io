// src/data/indicadoresMunicipais.js
//
// Indicadores por município (scripts/build_indicadores_municipais.py):
// agroindústrias (total e cadastro IDR), km de estradas (total, rural e
// convênios SEAB 2026), associações de municípios (27 municípios estão em
// duas) e regional do IDR.
//
// Vem do bucket privado (deriva de dado do IDR/SEAB) e é buscado no máximo
// uma vez, na primeira ficha aberta — mesmo contrato de carMunicipios.js.
// getIndicadores soma qualquer conjunto de municípios: um só (ficha
// municipal) ou uma regional inteira (ficha regional).

import { dgJsonResumo } from './datageoClient.js';
import { semPrivado } from './acessoExterno.js';
import { somaSup, temSuprimida } from './resumosExternos.js';

const URL = '/privado/indicadores-municipios.json';
// Externo: cópia com supressão, em externo/ no bucket (build_resumos_externos.mjs).
const URL_EXTERNO = 'indicadores-municipios.json';
// agro_sif só na cópia do externo (parte aberta, sem o total: build_resumos_externos.mjs).
const CAMPOS = ['agro_total', 'agro_sif', 'agro_idr', 'km_total', 'km_rural', 'km_conv'];

let _promessa = null;

export function loadIndicadores() {
  _promessa ??= dgJsonResumo(URL, URL_EXTERNO)
    .then((d) => {
      if (!d) throw new Error(`${URL}: indisponível`);
      return d;
    })
    .catch((err) => {
      _promessa = null; // falha não fica em cache
      throw err;
    });
  return _promessa;
}

/**
 * Soma dos indicadores dos municípios `ibges`, com as associações e regionais
 * envolvidas (distintas, na ordem de aparição), ou null sem dado. Nunca lança.
 */
export async function getIndicadores(ibges) {
  try {
    const dados = await loadIndicadores();
    return somarIndicadores(dados, ibges);
  } catch (err) {
    console.warn('[DataGeo:indicadores] indisponível:', err?.message);
    return null;
  }
}

export function somarIndicadores(dados, ibges) {
  const itens = ibges.map((c) => dados?.municipios?.[String(c)]).filter(Boolean);
  if (!itens.length) return null;
  const soma = Object.fromEntries(CAMPOS.filter((k) => itens.some((it) => k in it)).map((k) => [k, somaSup(itens.map((it) => it[k]))]));
  const distintos = (k) => [...new Set(itens.flatMap((it) => it[k] ?? []).filter(Boolean))];
  // Externo: agro_idr somado como piso (célula 1-2 conta 1); agro_sif é aberto; sem agro_total.
  const agroIdrParcial = semPrivado() && temSuprimida(itens.map((it) => it.agro_idr)) && itens.length > 1;
  return {
    ...soma,
    ...(agroIdrParcial ? { agro_idr_parcial: true } : {}),
    ...(itens.length === 1 && itens[0].quase ? { quase: itens[0].quase } : {}),
    n: itens.length,
    associacoes: distintos('associacoes').map((sigla) => ({ sigla, nome: dados.associacoes?.[sigla] ?? '' })),
    regionais: distintos('regional'),
  };
}
