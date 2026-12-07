// src/data/ipardes.js
//
// Indicadores do IPARDES (BDEweb) por município: public/data/ipardes-municipios.json,
// gerado por scripts/build_ipardes.mjs. Buscado no máximo uma vez (mesmo
// contrato de protecaoSocial.js). Na ficha municipal: o registro do município
// e a posição dele entre os 399 nos indicadores principais. Na ficha regional:
// as somas (PIB, empregos, finanças, produção, rebanho, projeção); índices
// (IPDM, IDHM, IDEB) não somam e ficam de fora.

const URL = '/data/ipardes-municipios.json';

let _promessa = null;

export function loadIpardes() {
  _promessa ??= fetch(URL)
    .then((resp) => {
      if (!resp.ok) throw new Error(`${URL}: HTTP ${resp.status}`);
      return resp.json();
    })
    .catch((err) => {
      _promessa = null; // falha não fica em cache
      throw err;
    });
  return _promessa;
}

/** Indicadores com posição no PR: [chave, leitor, maior é melhor?]. */
export const RANKEADOS = Object.freeze([
  ['ipdm', (m) => m.ipdm?.geral, true],
  ['pibPc', (m) => m.pib?.pc, true],
  ['idhm', (m) => m.idhm?.geral, true],
  ['emprego', (m) => m.emprego?.por1000, true],
  ['receitaPc', (m) => m.financas?.receitaPc, true],
  ['mortInfantil', (m) => m.saude?.mortInfantil, false],
  ['idebAI', (m) => m.educacao?.idebAI?.[1], true],
  ['agroValor', (m) => m.agro?.valor, true],
]);

/** Posição (1 = melhor) do município em cada indicador de RANKEADOS, entre os que têm o dado. */
export function posicoes(municipios, ibge) {
  const alvo = municipios?.[ibge];
  if (!alvo) return {};
  const out = {};
  for (const [chave, ler, maiorMelhor] of RANKEADOS) {
    const meu = ler(alvo);
    if (!Number.isFinite(meu)) continue;
    const todos = Object.values(municipios).map(ler).filter(Number.isFinite);
    const melhores = todos.filter((x) => (maiorMelhor ? x > meu : x < meu)).length;
    out[chave] = { pos: melhores + 1, n: todos.length };
  }
  return out;
}

const soma = (itens, ler) => {
  const vs = itens.map(ler).filter(Number.isFinite);
  return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
};
const sem = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

/** Soma do recorte (ficha regional): só o que é aditivo. */
export function agregar(itens) {
  const com = (k) => itens.filter((m) => m[k]);
  const out = {};
  const pib = com('pib');
  if (pib.length) out.pib = sem({ ano: pib[0].pib.ano, total: soma(pib, (m) => m.pib.total), anoVab: pib[0].pib.anoVab, agro: soma(pib, (m) => m.pib.agro), industria: soma(pib, (m) => m.pib.industria), servicos: soma(pib, (m) => m.pib.servicos), adm: soma(pib, (m) => m.pib.adm), vab: soma(pib, (m) => m.pib.vab) });
  const em = com('emprego');
  if (em.length) {
    const secoes = new Map();
    for (const m of em) for (const [nome, n] of m.emprego.secoes ?? []) secoes.set(nome, (secoes.get(nome) ?? 0) + n);
    out.emprego = sem({ ano: em[0].emprego.ano, total: soma(em, (m) => m.emprego.total), agro: soma(em, (m) => m.emprego.agro), secoes: [...secoes].sort((a, b) => b[1] - a[1]).slice(0, 5), parcial: true });
  }
  const fin = com('financas');
  if (fin.length) out.financas = sem({ ano: fin[0].financas.ano, receita: soma(fin, (m) => m.financas.receita), despesa: soma(fin, (m) => m.financas.despesa), pessoal: soma(fin, (m) => m.financas.pessoal), investimentos: soma(fin, (m) => m.financas.investimentos), tributaria: soma(fin, (m) => m.financas.tributaria), fpm: soma(fin, (m) => m.financas.fpm), anoFpm: fin[0].financas.anoFpm });
  const san = com('saneamento');
  if (san.length) {
    const agua = soma(san, (m) => m.saneamento.agua);
    const esgoto = soma(san, (m) => m.saneamento.esgoto);
    out.saneamento = sem({ ano: san[0].saneamento.ano, agua, esgoto, esgotoSobreAgua: agua ? Math.round((esgoto / agua) * 1000) / 10 : null });
  }
  const ag = com('agro');
  if (ag.length) {
    const culturas = new Map();
    for (const m of ag) {
      for (const [nome, val, area] of m.agro.culturas ?? []) {
        const c = culturas.get(nome) ?? [0, 0];
        culturas.set(nome, [c[0] + val, c[1] + (area ?? 0)]);
      }
    }
    out.agro = sem({
      ano: ag[0].agro.ano, valor: soma(ag, (m) => m.agro.valor), area: soma(ag, (m) => m.agro.area),
      culturas: [...culturas].map(([n, [val, area]]) => [n, val, area]).sort((a, b) => b[1] - a[1]).slice(0, 6), parcial: true,
      anoRebanho: ag[0].agro.anoRebanho, bovinos: soma(ag, (m) => m.agro.bovinos), suinos: soma(ag, (m) => m.agro.suinos),
      galinaceos: soma(ag, (m) => m.agro.galinaceos), vacasOrdenhadas: soma(ag, (m) => m.agro.vacasOrdenhadas), ovinos: soma(ag, (m) => m.agro.ovinos),
      estab: soma(ag, (m) => m.agro.estab), estabHa: soma(ag, (m) => m.agro.estabHa), anoEstab: ag[0].agro.anoEstab,
    });
  }
  const pj = com('projecao');
  if (pj.length) {
    out.projecao = {};
    for (const ano of Object.keys(pj[0].projecao)) out.projecao[ano] = soma(pj, (m) => m.projecao[ano]);
  }
  return out;
}

/**
 * Resumo para a ficha: um município -> {n: 1, m, pos}; vários -> {n, m: soma}.
 * @param {{municipios: Object<string, Object>, citacao?: string}|null} dados
 */
export function resumirIpardes(dados, ibges) {
  const lista = (ibges ?? []).map(String);
  const itens = lista.map((c) => dados?.municipios?.[c]).filter(Boolean);
  if (!itens.length) return null;
  if (lista.length === 1) return { n: 1, m: itens[0], pos: posicoes(dados.municipios, lista[0]), regionalizacoes: dados.regionalizacoes ?? {} };
  return { n: itens.length, m: agregar(itens), pos: {}, regionalizacoes: dados.regionalizacoes ?? {} };
}

/** Nunca lança: sem o arquivo, a ficha segue sem as seções do IPARDES. */
export async function getIpardes(ibges) {
  try {
    return resumirIpardes(await loadIpardes(), ibges);
  } catch (err) {
    console.warn('[DataGeo:ficha] IPARDES indisponível:', err?.message);
    return null;
  }
}
