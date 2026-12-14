// src/data/susaf.js
//
// Adesão ao SUSAF-PR por município: /privado/susaf-pr.json
// (scripts/build_susaf.py, a partir do mapa da ADAPAR e da lista de SIMs da
// SEAB). Privado porque traz responsável e contato de cada SIM.
//
// Buscado no máximo uma vez, na primeira ficha aberta.

import { dgJsonResumo } from './datageoClient.js';
import { semPrivado } from './acessoExterno.js';
import { susafAgregadoExterno } from './agregadoExterno.js';

const URL = '/privado/susaf-pr.json';
// Externo: cópia sem contatos e com supressão, em externo/ no bucket (build_resumos_externos.mjs).
const URL_EXTERNO = 'susaf-pr.json';
let _promessa = null;

function loadSusaf() {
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
 * Um município: a entrada dele (ou `adesao: null` se não aderiu). Vários
 * (regional): quantos aderiram e quantos estabelecimentos foram indicados.
 */
export function resumirSusaf(dados, ibges) {
  if (!dados?.municipios) return null;
  const cods = (ibges ?? []).map(String);
  const base = { dataMapa: dados.dataMapa, fonte: dados.fonte };
  if (cods.length === 1) {
    const m = dados.municipios[cods[0]];
    return { ...base, n: 1, adesao: m?.adesao ?? null, estabelecimentos: m?.estabelecimentos ?? null,
      suspenso: Boolean(m?.suspenso), sim: m?.sim ?? null, semMapa: Boolean(m?.sem_mapa) };
  }
  const itens = cods.map((c) => dados.municipios[c]).filter(Boolean);
  return {
    ...base,
    n: cods.length,
    aderiram: itens.length,
    viaConsorcio: itens.filter((m) => m.adesao === 'consorcio').length,
    estabelecimentos: itens.reduce((a, m) => a + (m.estabelecimentos ?? 0), 0), // só interno: o externo não vê a regional
  };
}

/** Para a ficha: nunca lança (a ficha segue sem a seção). */
export async function getSusaf(ibges) {
  try {
    const dados = await loadSusaf();
    // Externo na regional/estado: piso da cópia municipal (agregadoExterno.js).
    if (semPrivado() && (ibges ?? []).length > 1) return susafAgregadoExterno(dados, ibges);
    return resumirSusaf(dados, ibges);
  } catch (err) {
    console.warn('[DataGeo:ficha] SUSAF indisponível:', err?.message);
    return null;
  }
}
