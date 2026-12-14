// src/data/resumosCamadas.js
//
// Resumo por município das camadas públicas que viraram seção da ficha
// (scripts/build_resumos_camadas.py): armazéns, pivôs, GD solar, comunidades
// tradicionais e reforma agrária, torres de celular, usinas, subestações,
// SUAS, umidade do solo e previsão de chuva. Sem dado pessoal: o arquivo é
// público e só traz contagens e somas. Regional e estado somam os blocos; as
// médias (umidade, chuva) vêm de soma e número de células, ponderadas.

let p = null;
/** O JSON dos resumos, ou null (falha). Nunca lança; falha não fica em cache. */
export function loadResumosCamadas() {
  p ??= fetch('/data/resumos-camadas-pr.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (!d) p = null;
      return d;
    });
  return p;
}

/**
 * Soma os blocos dos municípios pedidos. Devolve {municipios, areaKm2, blocos:
 * {chave: {campo: soma}}, umidade, chuva, fontes, ...} ou null sem dado.
 * `umidade` = {pctl médio, pctSeco}; `chuva` = {anom média em % da normal}.
 */
export function somarResumos(dados, ibges) {
  const lista = (ibges ?? []).map(String).filter((c) => dados?.areaKm2?.[c] !== undefined);
  if (!lista.length) return null;
  const blocos = {};
  let areaKm2 = 0;
  for (const c of lista) {
    areaKm2 += dados.areaKm2[c];
    for (const [chave, campos] of Object.entries(dados.municipios?.[c] ?? {})) {
      const b = (blocos[chave] ??= {});
      for (const [campo, v] of Object.entries(campos)) b[campo] = (b[campo] ?? 0) + v;
    }
  }
  const umi = blocos.umi;
  const umidade = umi?.c ? { pctl: umi.s / umi.c, pctSeco: ((umi.seco ?? 0) / umi.c) * 100 } : null;
  const chuva = blocos.chuva?.c ? { anom: blocos.chuva.s / blocos.chuva.c } : null;
  return {
    municipios: lista.length,
    areaKm2,
    blocos,
    umidade,
    chuva,
    umidadeData: dados.umidadeData,
    chuvaMeses: dados.chuvaMeses ?? [],
    fontes: dados.fontes ?? {},
  };
}

export async function getResumosCamadas(ibges) {
  return somarResumos(await loadResumosCamadas(), ibges);
}

/**
 * População, nascimentos, óbitos e vítimas (SINESP) somados de entradas de
 * municipios-info.json, no formato da ficha municipal. Só soma o que todos os
 * municípios com o campo têm no mesmo ano; a taxa por 100 mil fica de fora
 * (a população do SINESP não é a do ano da estimativa).
 */
export function somarPopulacao(itens) {
  const somaAno = (campo) => {
    const xs = itens.map((it) => it?.[campo]).filter((x) => x && Number.isFinite(Number(x.valor)));
    if (!xs.length || xs.some((x) => String(x.ano) !== String(xs[0].ano))) return null;
    return { ano: xs[0].ano, valor: xs.reduce((a, x) => a + Number(x.valor), 0) };
  };
  const seg = itens.map((it) => it?.seguranca).filter(Boolean);
  const mesmoAno = seg.length && seg.every((s) => s.ano === seg[0].ano);
  const seguranca = mesmoAno ? {
    ano: seg[0].ano,
    vitimas: seg.reduce((a, s) => a + Number(s.vitimas || 0), 0),
    vitimasPrev: seg.every((s) => s.vitimasPrev != null) ? seg.reduce((a, s) => a + Number(s.vitimasPrev), 0) : null,
    taxa100k: null,
  } : null;
  return { pop: somaAno('pop'), nascidos: somaAno('nascidos'), obitos: somaAno('obitos'), seguranca };
}
