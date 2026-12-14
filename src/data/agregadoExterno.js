// src/data/agregadoExterno.js
//
// Ficha regional e estadual do usuário externo. Regra do Avner (2026-12-14):
// os resumos das bases restritas também na regional e no estado. Para não
// reabrir a subtração que a auditoria 1 achou (total regional menos os
// municípios visíveis), tudo aqui é função pura da cópia municipal já
// suprimida e auditada (externo/ no bucket): nenhum total verdadeiro, nenhuma
// mediana e nenhum percentual saem da base completa.
//
// Cada contagem vira um piso {v, parcial}: soma do visível, célula suprimida
// (1 ou 2) conta como 1, município com menos de 3 famílias fica de fora.
// Campo retido por complemento ("quase todas") ou grupo suprimido inteiro
// pode esconder número grande: aí o campo some da regional.

/**
 * Piso de uma lista por município: número soma, null (célula 1-2) conta 1,
 * undefined (município sem o dado, 0 a 2) não conta mas deixa `parcial`.
 * Uma única célula suprimida sem nada visível segue "<3" (v null).
 */
export function piso(valores) {
  let soma = 0;
  let sup = 0;
  let vis = 0;
  let inc = 0;
  for (const v of valores) {
    if (v === null) sup += 1;
    else if (v === undefined) inc += 1;
    else { soma += Number(v) || 0; vis += 1; }
  }
  if (!vis && sup === 1 && !inc) return { v: null, parcial: false };
  if (!vis && !sup) return { v: 0, parcial: inc > 0 };
  return { v: soma + sup, parcial: sup > 0 || inc > 0 };
}

const ordenadas = (objs) => [...new Set(objs.flatMap((o) => Object.keys(o ?? {})))].sort();

/** Série por período ({periodo: n}) somada como piso; pequenos entram como desconhecidos. */
function serieExterna(ms, pequenos, campo) {
  const chaves = ordenadas(ms.map((m) => m[campo]));
  return Object.fromEntries(chaves.map((k) => [k, piso([...ms.map((m) => m[campo]?.[k]), ...pequenos.map(() => undefined)])]));
}

/** Campo simples, ou undefined se algum município o reteve por complemento (quase). */
function campo(ms, pequenos, k, ler = (m) => m[k]) {
  if (ms.some((m) => (m.quase ?? []).includes(k))) return undefined;
  return piso([...ms.map(ler), ...pequenos.map(() => undefined)]);
}

/** Grupo disjunto (pronaf, publico, atividade): some se algum município o suprimiu inteiro. */
function grupo(ms, pequenos, k) {
  if (ms.some((m) => m[k] === null)) return undefined;
  const chaves = ordenadas(ms.map((m) => m[k]));
  return Object.fromEntries(chaves.map((c) => [c, piso([...ms.map((m) => m[k]?.[c]), ...pequenos.map(() => undefined)])]));
}

/**
 * Produtos: nº de famílias por produto (piso). Produto ausente num município conta 0: a cópia
 * omite o produto pequeno e também o retido por complemento (pode ser grande), então é só piso.
 */
function produtos(ms, pequenos) {
  const nomes = [...new Set(ms.flatMap((m) => (m.produtos ?? []).map((p) => p.p)))];
  return nomes.map((p) => {
    const r = piso([...ms.map((m) => {
      const it = (m.produtos ?? []).find((x) => x.p === p);
      return it ? it.n : undefined;
    }), ...pequenos.map(() => undefined)]);
    return { p, ...r };
  }).filter((x) => x.v !== 0).sort((a, b) => (b.v ?? 1) - (a.v ?? 1));
}

/** PJ com sede nos municípios (cópia caf-pj-municipios.json): tipos e famílias sócias, como piso. */
function pjExterno(pj, cods) {
  if (!pj?.municipios) return null;
  const its = cods.map((c) => pj.municipios[c]).filter((m) => m && !m.pequeno);
  const peq = cods.map((c) => pj.municipios[c]).filter((m) => m?.pequeno);
  const tipos = Object.fromEntries((pj.tipos ?? []).map((t) => [t, piso([...its.map((m) => m.pj?.[t]), ...peq.map(() => undefined)])]));
  return { tipos, associadas: campo(its, peq, 'associadas') };
}

/**
 * CAF da regional ou do estado para o externo, só a partir da cópia municipal.
 * `dados` = externo/caf-municipios.json, `pj` = externo/caf-pj-municipios.json.
 */
export function cafAgregadoExterno(dados, pj, ibges) {
  const cods = (ibges ?? []).map(String);
  if (!dados?.municipios || cods.length < 2) return null;
  const todos = cods.map((c) => dados.municipios[c]).filter(Boolean);
  if (!todos.length) return null;
  const ms = todos.filter((m) => !m.pequeno);
  const pequenos = todos.filter((m) => m.pequeno);
  // vencer e vencidas retidos juntos (o resto N - ambos dava 1-2): podem ser grandes.
  const venceJunto = ms.some((m) => m.vencer === null && m.vencidas === null);
  const mo = (k) => (k === 'contratada' && ms.some((m) => m.mo?.contratada === null)
    ? undefined : campo(ms, pequenos, `mo.${k}`, (m) => m.mo?.[k]));
  const { referencia, anterior, vence_dias: venceDias } = dados;
  return {
    agregadoExterno: true,
    municipios: cods.length,
    comDado: todos.length,
    pequenos: pequenos.length,
    caf: serieExterna(ms, pequenos, 'caf'),
    dap: serieExterna(ms, pequenos, 'dap'),
    inativas: campo(ms, pequenos, 'inativas'),
    vencer: venceJunto ? undefined : campo(ms, pequenos, 'vencer'),
    vencidas: venceJunto ? undefined : campo(ms, pequenos, 'vencidas'),
    produtos: produtos(ms, pequenos),
    com_producao: campo(ms, pequenos, 'com_producao'),
    mo: { familiar: mo('familiar'), com_contratada: mo('com_contratada'), contratada: mo('contratada') },
    pronaf: grupo(ms, pequenos, 'pronaf'),
    publico: grupo(ms, pequenos, 'publico'),
    atividade: grupo(ms, pequenos, 'atividade'),
    ...Object.fromEntries(['mulheres', 'jovens', 'membros', 'escol_baixa', 'nao_prop', 'aposent', 'bolsa', 'idr']
      .map((k) => [k, campo(ms, pequenos, k)])),
    pj: pjExterno(pj, cods),
    meta: { referencia, anterior, venceDias },
  };
}

/** SUSAF da regional ou do estado para o externo: adesão (não suprimida) e estabelecimentos como piso. */
export function susafAgregadoExterno(dados, ibges) {
  const cods = (ibges ?? []).map(String);
  if (!dados?.municipios) return null;
  const itens = cods.map((c) => dados.municipios[c]).filter(Boolean);
  const aderiram = itens.filter((m) => m.adesao);
  // sem_mapa: o mapa não traz o número (não é supressão): fica fora do piso e marca parcial.
  const est = piso(aderiram.map((m) => (m.sem_mapa ? undefined : m.estabelecimentos)));
  return {
    dataMapa: dados.dataMapa, fonte: dados.fonte, n: cods.length,
    aderiram: aderiram.length,
    viaConsorcio: aderiram.filter((m) => m.adesao === 'consorcio').length,
    estabelecimentos: est.v,
    parcial: est.parcial,
  };
}
