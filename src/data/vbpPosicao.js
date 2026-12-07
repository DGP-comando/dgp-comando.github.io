// src/data/vbpPosicao.js
//
// Posição do município no VBP (SEAB/DERAL) e no VBP/ha, dentro da regional do
// IDR e no estado, para a seção de economia da ficha municipal. Funções puras:
// `info` é municipios-info.json (.municipios) e `regionais` mapeia IBGE ->
// nome da regional (de indicadores-municipios.json, no bucket privado).
//
// O VBP/ha usa a área TOTAL do município (mesmo critério de municipios-info) e
// a média de um recorte é soma do VBP sobre soma da área — a mesma conta da
// ficha regional (infoAgregada), para os números baterem entre as duas.

const KM2_HA = 100;

/** Posição (1 = maior) de `ibge` entre `itens`, pela chave `valor`. */
function ranking(itens, ibge, valor) {
  const validos = itens.filter((it) => Number.isFinite(valor(it)));
  const alvo = validos.find((it) => it.ibge === ibge);
  if (!alvo) return null;
  const v = valor(alvo);
  return { pos: validos.filter((it) => valor(it) > v).length + 1, n: validos.length };
}

function mediaHa(itens) {
  const area = itens.reduce((a, it) => a + it.area, 0);
  return area > 0 ? itens.reduce((a, it) => a + it.vbp, 0) / (area * KM2_HA) : null;
}

function recorte(itens, ibge) {
  const porHa = (it) => (it.area > 0 ? it.vbp / (it.area * KM2_HA) : NaN);
  return {
    vbp: ranking(itens, ibge, (it) => it.vbp),
    ha: ranking(itens, ibge, porHa),
    mediaHa: mediaHa(itens.filter((it) => it.area > 0)),
  };
}

/**
 * @returns {{estado: object, regiao: object|null}|null} posições `{pos, n}` de
 *   VBP e VBP/ha e a média de VBP/ha (R$/ha) de cada recorte; null se o
 *   município não tem VBP.
 */
export function posicaoVbp(info, regionais, ibge) {
  const cod = String(ibge);
  const itens = Object.entries(info ?? {})
    .filter(([, it]) => Number.isFinite(it?.vbp?.valB))
    .map(([c, it]) => ({ ibge: String(c), vbp: it.vbp.valB, area: Number(it.areaKm2) || 0 }));
  if (!itens.some((it) => it.ibge === cod)) return null;
  const nomeRegional = regionais?.[cod] ?? null;
  const daRegional = nomeRegional ? itens.filter((it) => regionais[it.ibge] === nomeRegional) : [];
  return {
    estado: recorte(itens, cod),
    regiao: daRegional.length ? { nome: nomeRegional, ...recorte(daRegional, cod) } : null,
  };
}
