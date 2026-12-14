// src/data/vbpSerie.js
//
// VBP dos últimos 10 anos por município (SEAB/DERAL, R$ correntes), para o
// gráfico de barras da ficha. Arquivo público (scripts/build_vbp_serie.py);
// regional e estado somam os municípios.

let p = null;
/** O JSON da série, ou null (falha). Nunca lança; falha não fica em cache. */
export function loadVbpSerie() {
  p ??= fetch('/data/vbp-serie-municipios.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (!d) p = null;
      return d;
    });
  return p;
}

/** {anos, valores, fonte} somados nos municípios pedidos; null sem dado. */
export function somarSerie(dados, ibges) {
  const linhas = (ibges ?? []).map((c) => dados?.municipios?.[String(c)]).filter(Array.isArray);
  if (!linhas.length) return null;
  const valores = dados.anos.map((_, i) => linhas.reduce((a, l) => a + (Number(l[i]) || 0), 0));
  return { anos: dados.anos, valores, fonte: dados.fonte };
}

export async function getVbpSerie(ibges) {
  return somarSerie(await loadVbpSerie(), ibges);
}
