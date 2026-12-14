// src/data/programasIdr.js
//
// URs dos programas do IDR por município para o tooltip do município, a partir
// das mesmas camadas de pontos (src/maplibre/layers/programasIdr.js). Conta pelo
// município declarado na planilha (`ibge`), não pelo ponto, e deixa de fora o
// produtor desligado do programa. Bucket privado: sem sessão o loader devolve
// null e a linha some.

import { dgFetchData, dgJsonResumo } from './datageoClient.js';
import { semPrivado } from './acessoExterno.js';
import { somaSup, temSuprimida } from './resumosExternos.js';

export const UR_ARQUIVOS = Object.freeze([
  ['Grãos', '/privado/urs-graos-pr.geojson'],
  ['Café', '/privado/urs-cafe-pr.geojson'],
  ['Piscicultura', '/privado/urs-piscicultura-pr.geojson'],
  ['Pecuária de Corte', '/privado/urs-pecuaria-corte-pr.geojson'],
]);

const desligado = (p) => /desligad/i.test(p?.['Observação'] ?? '');

/** {<ibge>: {total, programas: {<programa>: n}}}; `colecoes` na ordem de UR_ARQUIVOS. */
export function ursPorMunicipio(colecoes) {
  const out = {};
  UR_ARQUIVOS.forEach(([programa], i) => {
    for (const f of colecoes[i]?.features ?? []) {
      const p = f.properties ?? {};
      if (!p.ibge || desligado(p)) continue;
      const m = (out[p.ibge] ??= { total: 0, programas: {} });
      m.total += 1;
      m.programas[programa] = (m.programas[programa] ?? 0) + 1;
    }
  });
  return out;
}

const json = (url) => dgFetchData(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

let p = null;
/** Contagem por município, ou null se algum arquivo faltar (sem sessão; tenta de novo depois). Nunca lança. */
export function loadUrsMunicipios() {
  p ??= Promise.all(UR_ARQUIVOS.map(([, url]) => json(url))).then((colecoes) => {
    if (colecoes.some((c) => !c)) {
      p = null;
      return null;
    }
    return ursPorMunicipio(colecoes);
  });
  return p;
}

// ------------------------------------------------------ URs do GETEC (ficha)

/**
 * URs do GETEC nos municípios: {total, comPonto, projetos: [[projeto, n]]}
 * (projetos do maior para o menor), conta pelo município da UR. null sem dado.
 */
export function resumoUrsGetec(fc, ibges) {
  if (!fc) return null;
  const alvo = new Set((ibges ?? []).map(String));
  const projetos = {};
  let total = 0;
  let comPonto = 0;
  for (const { properties: p } of fc.features ?? []) {
    if (!alvo.has(String(p.ibge))) continue;
    total += 1;
    if (!/centro do município/.test(p['Checagem da coordenada'] ?? '')) comPonto += 1;
    projetos[p.Projeto] = (projetos[p.Projeto] ?? 0) + 1;
  }
  return { total, comPonto, projetos: Object.entries(projetos).sort((a, b) => b[1] - a[1]) };
}

/**
 * Mesmo resumo a partir da cópia do externo (externo/getec-urs-municipios.json
 * no bucket): só contagem por projeto, sem total publicado (ele somaria aos
 * projetos e recuperaria a célula suprimida). Total = soma dos projetos
 * visíveis; `parcial` avisa que há projeto com 1 ou 2 URs fora da soma.
 */
export function resumoUrsGetecAgregado(d, ibges) {
  if (!d?.municipios) return null;
  const porProjeto = {};
  const vals = [];
  for (const c of ibges ?? []) {
    for (const [proj, n] of Object.entries(d.municipios[String(c)]?.projetos ?? {})) {
      vals.push(n);
      (porProjeto[proj] ??= []).push(n);
    }
  }
  // Cada projeto é piso como o total: célula 1-2 conta 1; só célula suprimida sozinha fica fora ("<3").
  const projetos = Object.entries(porProjeto).map(([p, ns]) => [p, somaSup(ns)]).filter(([, v]) => v !== null && v > 0);
  return { total: somaSup(vals), projetos: projetos.sort((a, b) => b[1] - a[1]), parcial: temSuprimida(vals) };
}

let pGetec = null;
let pGetecExterno = null;
/**
 * Resumo das URs do GETEC. Interno: conta a camada de pontos (privado).
 * Externo: a cópia agregada; na regional/estado, o piso somado dela. Nunca lança; null sem dado.
 */
export function getUrsGetec(ibges) {
  if (semPrivado()) {
    pGetecExterno ??= dgJsonResumo('/privado/getec-urs-pr.geojson', 'getec-urs-municipios.json').then((d) => {
      if (!d) pGetecExterno = null;
      return d;
    });
    return pGetecExterno.then((d) => resumoUrsGetecAgregado(d, ibges));
  }
  pGetec ??= json('/privado/getec-urs-pr.geojson').then((d) => {
    if (!d) pGetec = null;
    return d;
  });
  return pGetec.then((d) => resumoUrsGetec(d, ibges));
}
