// src/data/vigiagua.js
//
// VIGIAGUA/SISAGUA do Ministério da Saúde por município
// (public/data/vigiagua-municipios.json, scripts/build_vigiagua.py):
// população abastecida e pontos de captação por forma (SAA, SAC, SAI) e as
// análises de vigilância dos últimos 12 meses em contagens [testes, fora do
// padrão]. Tudo soma, então serve a ficha municipal e a regional.

const URL = '/data/vigiagua-municipios.json';
export const FORMAS = Object.freeze(['SAA', 'SAC', 'SAI']);
let _promessa = null;

function carrega() {
  _promessa ??= fetch(URL)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${URL}: HTTP ${r.status}`))))
    .catch((err) => {
      _promessa = null; // falha não fica em cache
      throw err;
    });
  return _promessa;
}

const somaPar = (a, b) => (b ? [(a?.[0] ?? 0) + b[0], (a?.[1] ?? 0) + b[1]] : a);

/** Soma os municípios pedidos. null quando nenhum tem dado. */
export function resumirVigiagua(dados, ibges) {
  const itens = (ibges ?? []).map((c) => dados?.municipios?.[String(c)]).filter(Boolean);
  if (!itens.length) return null;
  const pop = {};
  const captacao = { sup: 0, sub: 0 };
  const vig = {};
  for (const it of itens) {
    for (const f of FORMAS) {
      const p = it.pop?.[f];
      if (p) {
        const a = pop[f] ?? { n: 0, pop: 0, rural: 0 };
        pop[f] = { n: a.n + p.n, pop: a.pop + p.pop, rural: a.rural + p.rural };
      }
      const c = it.captacao?.[f];
      if (c) {
        captacao.sup += c.sup ?? 0;
        captacao.sub += c.sub ?? 0;
      }
      const v = it.vig?.[f];
      if (v) {
        const a = vig[f] ?? { amostras: 0 };
        vig[f] = {
          amostras: a.amostras + v.amostras,
          ec: somaPar(a.ec, v.ec), ct: somaPar(a.ct, v.ct), tu: somaPar(a.tu, v.tu), cl: somaPar(a.cl, v.cl),
        };
      }
    }
  }
  return { pop, captacao, vig, periodo: dados.vigilancia, anoCadastro: dados.anoCadastro, fonte: dados.fonte };
}

/** Nunca lança: a ficha segue sem a seção. */
export async function getVigiagua(ibges) {
  try {
    return resumirVigiagua(await carrega(), ibges);
  } catch (err) {
    console.warn('[DataGeo:ficha] VIGIAGUA indisponível:', err?.message);
    return null;
  }
}
