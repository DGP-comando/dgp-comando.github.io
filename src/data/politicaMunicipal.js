// src/data/politicaMunicipal.js
//
// Prefeitos e câmaras municipais por partido (TSE, eleições de 2024). Dado
// público de agente político, em /data (sem sessão): prefeito e partido vêm
// de municipios-info.json; vereadores de camaras-municipais-pr.json
// (scripts/build_camaras_municipais.py), só nome de urna, partido e votos.

let p = null;
/** O JSON das câmaras, ou null (falha). Nunca lança; falha não fica em cache. */
export function loadCamaras() {
  p ??= fetch('/data/camaras-municipais-pr.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (!d) p = null;
      return d;
    });
  return p;
}

/** Contagem por chave, do maior para o menor; empate em ordem alfabética. */
function contarPor(itens, chave) {
  const n = new Map();
  for (const it of itens) {
    const k = it[chave] || 'Sem partido';
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
}

/**
 * Câmara do recorte. Um município: a lista dos eleitos e a bancada por
 * partido. Vários (regional, estado): só a bancada somada. null sem dado.
 */
export function resumoCamaras(dados, ibges) {
  const camaras = (ibges ?? []).map((c) => dados?.municipios?.[String(c)]).filter((c) => c?.vereadores?.length);
  if (!camaras.length) return null;
  const vereadores = camaras.flatMap((c) => c.vereadores);
  const base = {
    municipios: camaras.length,
    total: vereadores.length,
    porPartido: contarPor(vereadores, 'partido'),
    fonte: dados.fonte,
    nota: dados.nota,
  };
  return (ibges.length === 1) ? { ...base, vagas: camaras[0].vagas, vereadores } : base;
}

export async function getCamaras(ibges) {
  return resumoCamaras(await loadCamaras(), ibges);
}

/**
 * Prefeitos eleitos por partido nos municípios pedidos, a partir de
 * municipios-info.json (`municipios` = {ibge: {prefeito, partido}}). null
 * sem nenhum prefeito.
 */
export function prefeitosPorPartido(municipios, ibges) {
  const itens = (ibges ?? []).map((c) => municipios?.[String(c)]).filter((m) => m?.prefeito);
  if (!itens.length) return null;
  return { total: itens.length, semDado: ibges.length - itens.length, porPartido: contarPor(itens, 'partido') };
}

// --- secretários do executivo (scripts/build_secretarios.py) ---------------

let _sec = null;
/** secretarios-pr.json, ou null. Nunca lança; falha não fica em cache. */
export function loadSecretarios() {
  _sec ??= fetch('/data/secretarios-pr.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (!d) _sec = null;
      return d;
    });
  return _sec;
}

/**
 * Município (1 ibge): {tipo:'municipio', lista|null, ...fontes}.
 * Estado (todos os municípios): {tipo:'estado', lista}. Regional: null.
 */
export function resumoSecretarios(dados, ibges, totalEstado = 399) {
  if (!dados || !ibges?.length) return null;
  if (ibges.length === 1) {
    const lista = dados.municipios?.[String(ibges[0])] ?? null;
    return { tipo: 'municipio', lista, fonte: dados.fonteMunicipios, nota: dados.notaMunicipios, ano: dados.ano };
  }
  if (ibges.length >= totalEstado && dados.estado?.length) {
    return { tipo: 'estado', lista: dados.estado, fonte: dados.fonteEstado, gerado: dados.gerado };
  }
  return null;
}

export async function getSecretarios(ibges) {
  return resumoSecretarios(await loadSecretarios(), ibges);
}
