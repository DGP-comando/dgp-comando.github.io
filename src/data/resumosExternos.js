// src/data/resumosExternos.js
//
// Cópia dos resumos das bases restritas para o usuário externo. Regra do
// Avner (2026-12-13): o externo vê tudo que não for dado pessoal, inclusive
// os resumos agregados; os registros individuais seguem privados.
//
// Decisões da mesma data, depois da auditoria de vazamento:
// - Só a FICHA MUNICIPAL. Nada de regional nem estado: regional menos os
//   municípios visíveis recuperava as células suprimidas.
// - Supressão de célula pequena: contagem 1 ou 2 vira null ("<3" na ficha);
//   mediana, média e renda só saem com base de 3 ou mais.
// - Nenhum bloco que soma a um total publicado (escolaridade, posse, faixas de
//   área, grupos, idade; grupos DAP/CAF da ADAPAR; total do GETEC): a
//   subtração recuperava as células suprimidas. Só saem contagens soltas.
// - Lista de campos explícita: campo novo da origem não vaza por padrão.
//
// A cópia mora no bucket, em externo/ (data/privado/externo/), liberada ao
// externo pela migration 060 do c2-parana. Funções puras; gerador em
// scripts/build_resumos_externos.mjs; testes em resumosExternos.test.mjs.

export const LIMITE = 3;
export const NOTA_SUPRESSAO =
  'Contagens de 1 ou 2 aparecem como "<3"; quando o que falta para o total é 1 ou 2, "quase todas". Medianas e rendas só com 3 ou mais famílias (supressão de célula pequena, LGPD).';

/** Contagem pequena (1 ou 2) vira null; 0 e 3+ passam. */
export const sup = (v) => (typeof v === 'number' && v > 0 && v < LIMITE ? null : v);
const supObj = (o, chaves) => Object.fromEntries(chaves.filter((k) => o && k in o).map((k) => [k, sup(o[k])]));
const base3 = (b) => typeof b === 'number' && b >= LIMITE;
const ultima = (serie) => (serie && typeof serie === 'object'
  ? Object.entries(serie).sort(([a], [b]) => a.localeCompare(b)).at(-1)?.[1] : undefined);
const supSerie = (s) => (s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, sup(v)])) : undefined);
const soma = (xs) => (xs ?? []).reduce((a, x) => a + (Number(x?.n) || 0), 0);
const so = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const pequena = (v) => typeof v === 'number' && v > 0 && v < LIMITE;

/**
 * Subcontagem X de um total T publicado: sai só se X e o complemento T - X
 * forem 0 ou 3+ (o complemento por subtração também é contagem). Senão null.
 * Total já suprimido (1-2): só a regra da própria parte vale.
 */
export const subconta = (x, t) => (pequena(x) || (typeof x === 'number' && typeof t === 'number' && !pequena(t) && pequena(t - x))
  ? null : x);

/**
 * Grupo de categorias disjuntas dentro de um total T (Pronaf A/B/V, público,
 * atividade). Célula 1-2 vira null, mas o grupo inteiro vira null quando a
 * subtração fixaria uma célula (resto - suprimidas < 3) ou quando o resto
 * sem grupo dá 1 ou 2.
 */
export function grupoDisjunto(o, chaves, t) {
  if (!o) return undefined;
  const vals = chaves.filter((k) => k in o).map((k) => [k, o[k]]);
  const s = vals.filter(([, v]) => pequena(v)).length;
  const resto = t - vals.filter(([, v]) => !pequena(v)).reduce((a, [, v]) => a + (Number(v) || 0), 0);
  if (typeof t === 'number' && ((s > 0 && resto - s < LIMITE) || (s === 0 && pequena(resto)))) return null;
  return Object.fromEntries(vals.map(([k, v]) => [k, sup(v)]));
}

/**
 * Um município do CAF. `m` é o recorte de caf-municipios.json (build_caf.py).
 * Bases: famílias ativas N (caf, última extração), ativas em 2024
 * (caf['2024-07']), famílias com área > 0 (faixas sem "Sem área", mais as
 * acima do teto) e painel (painel.n). Município com N < 3: tudo null, até os
 * zeros (descreveriam 1 ou 2 famílias). Renda por hectare de 2024 e do painel
 * não sai: o build não dá a base delas.
 */
export function cafExterno(m) {
  const N = ultima(m.caf);
  const ativas24 = m.caf?.['2024-07'];
  if (!base3(N)) return { pequeno: true };
  // Campo retido porque o COMPLEMENTO dava 1-2 (o valor é quase o total): a ficha diz "quase todas", não "<3".
  const quase = [];
  const sc = (k, x, t) => {
    const r = subconta(x, t);
    if (r === null && !pequena(x)) quase.push(k);
    return r;
  };
  const comArea = soma((m.area?.faixas ?? []).filter((x) => x.f !== 'Sem área')) + (Number(m.area?.acima) || 0);
  const r = m.renda ?? {};
  const ok24 = base3(ativas24);
  const renda = so({
    rt: r.rt, rd: r.rd,
    rha: base3(comArea) ? r.rha : null, ha: base3(comArea) ? r.ha : null,
    rt24: ok24 ? r.rt24 : null, rd24: ok24 ? r.rd24 : null,
    var_rt: ok24 ? r.var_rt : null, var_rd: ok24 ? r.var_rd : null,
  });
  const p = m.painel;
  const painelOk = p && base3(p.n) && !pequena(N - p.n) && !(typeof ativas24 === 'number' && pequena(ativas24 - p.n));
  const painel = painelOk ? so({ n: p.n, rt: p.rt, rt24: p.rt24, var_rt: p.var_rt }) : null;
  const com = sc('mo.com_contratada', m.mo?.com_contratada, N);
  const mo = m.mo ? {
    // Membros que não trabalham no estabelecimento = membros - familiar: também não pode dar 1-2.
    familiar: sc('mo.familiar', m.mo.familiar, m.membros),
    com_contratada: com,
    contratada: com === 0 ? 0 : (base3(com) ? m.mo.contratada : null),
  } : undefined;
  // Produto sai só com n e N - n fora de 1-2 (contagem e renda juntas).
  const comProd = m.com_producao;
  const produtos = (m.produtos ?? m.top ?? [])
    .filter((t) => subconta(t.n, N) !== null && subconta(t.n, comProd) !== null && base3(t.n))
    .map((t) => ({ p: t.p, n: t.n, v: t.v }));
  return so({
    caf: supSerie(m.caf), dap: supSerie(m.dap),
    inativas: sup(m.inativas),
    // vencer e vencidas são disjuntos dentro de N: o resto N - ambos também não pode dar 1-2.
    ...(subconta((m.vencer ?? 0) + (m.vencidas ?? 0), N) === null && !pequena(m.vencer) && !pequena(m.vencidas)
      ? { vencer: null, vencidas: null }
      : { vencer: sc('vencer', m.vencer, N), vencidas: sc('vencidas', m.vencidas, N) }),
    renda, painel,
    fora_pct: m.fora_pct, n_prod: m.n_prod, idade: base3(soma(m.idade_faixas)) ? m.idade : null,
    produtos, n_produtos: m.n_produtos, com_producao: sc('com_producao', m.com_producao, N),
    mo,
    pronaf: grupoDisjunto(m.pronaf, ['A', 'B', 'V'], N),
    publico: grupoDisjunto(m.publico, ['assentados', 'quilombolas', 'indigenas', 'pncf', 'tradicionais'], N),
    atividade: grupoDisjunto(m.atividade, ['pescadores', 'extrativistas', 'aquicultores', 'silvicultores'], N),
    mulheres: sc('mulheres', m.mulheres, N), jovens: sc('jovens', m.jovens, m.membros), membros: m.membros,
    escol_baixa: sc('escol_baixa', m.escol_baixa, N), nao_prop: sc('nao_prop', m.nao_prop, N),
    aposent: sc('aposent', m.aposent, N), bolsa: sc('bolsa', m.bolsa, N), idr: sc('idr', m.idr, N),
    quase: quase.length ? quase : undefined,
  });
}

/** caf-municipios.json: só municípios (sem regionais nem estado). */
export function cafMunicipiosExterno(d) {
  const municipios = Object.fromEntries(Object.entries(d.municipios ?? {}).map(([k, v]) => [k, cafExterno(v)]));
  return { fonte: d.fonte, referencia: d.referencia, anterior: d.anterior, ipca: d.ipca, vence_dias: d.vence_dias,
    grupos: d.grupos, municipios, supressao: NOTA_SUPRESSAO };
}

/** caf-pj.json: contagem por tipo e famílias sócias; sem a lista de PJ e sem total. */
export function cafPjExterno(d, ativasPorMunicipio = {}) {
  const pequenos = Object.entries(ativasPorMunicipio).filter(([, n]) => !base3(n)).map(([k]) => [k, { pequeno: true }]);
  const municipios = Object.fromEntries([...Object.entries(d.municipios ?? {}).filter(([k]) => k.startsWith('41') && (base3(ativasPorMunicipio[k]) || !(k in ativasPorMunicipio))).map(([k, m]) =>
    [k, so({ pj: supObj(m.pj, d.tipos ?? Object.keys(m.pj ?? {})), associadas: subconta(m.associadas, ativasPorMunicipio[k]),
      quase: subconta(m.associadas, ativasPorMunicipio[k]) === null && !pequena(m.associadas) ? ['associadas'] : undefined })]), ...pequenos]);
  return { fonte: d.fonte, referencia: d.referencia, tipos: d.tipos, municipios, supressao: NOTA_SUPRESSAO };
}

/** adapar-exploracoes-municipios.json: só por atividade (os grupos DAP/CAF somam ao mesmo total). */
export function adaparExterno(d) {
  const municipios = Object.fromEntries(Object.entries(d.municipios ?? {}).map(([k, m]) => [k, { a: m.a.map(sup) }]));
  return { fonte: d.fonte, referencia: d.referencia, fonte_atividade: d.fonte_atividade, grupos: [],
    atividades: d.atividades, municipios, supressao: NOTA_SUPRESSAO };
}

/** susaf-pr.json: adesão e estabelecimentos; sem responsável, telefone e e-mail. */
export function susafExterno(d) {
  const municipios = Object.fromEntries(Object.entries(d.municipios ?? {}).map(([k, m]) =>
    [k, so({ adesao: m.adesao, suspenso: Boolean(m.suspenso), estabelecimentos: sup(m.estabelecimentos),
      sem_mapa: m.estabelecimentos === null ? true : undefined })]));
  return { fonte: d.fonte, dataMapa: d.dataMapa, municipios, supressao: NOTA_SUPRESSAO };
}

/** indicadores-municipios.json: agroindústrias suprimidas; km e associações passam. */
export function indicadoresExterno(d) {
  const municipios = Object.fromEntries(Object.entries(d.municipios ?? {}).map(([k, m]) => [k, {
    // agro_total = SIGSIF/MAPA + OSM (fonte aberta) + IDR. Com o total publicado, quem refaz a contagem
    // aberta recupera o IDR exato; então sai a parte aberta (sem supressão) e o IDR suprimido, sem total.
    agro_sif: typeof m.agro_total === 'number' && typeof m.agro_idr === 'number' ? m.agro_total - m.agro_idr : undefined,
    agro_idr: sup(m.agro_idr),
    km_total: m.km_total, km_rural: m.km_rural, km_conv: m.km_conv,
    associacoes: m.associacoes, regional: m.regional,
  }]));
  return { geradoEm: d.geradoEm, fonte: d.fonte, associacoes: d.associacoes, municipios, supressao: NOTA_SUPRESSAO };
}

/** URs do GETEC por município e projeto (a camada tem produtor e coordenada). Sem total: ele somaria aos projetos. */
export function ursGetecExterno(fc) {
  const brutos = {};
  for (const { properties: p } of fc.features ?? []) {
    if (!p?.ibge) continue;
    const m = (brutos[String(p.ibge)] ??= {});
    m[p.Projeto] = (m[p.Projeto] ?? 0) + 1;
  }
  const municipios = Object.fromEntries(Object.entries(brutos).map(([k, projetos]) =>
    [k, { projetos: Object.fromEntries(Object.entries(projetos).map(([proj, n]) => [proj, sup(n)])) }]));
  return { fonte: 'GETEC/IDR-Paraná, URs por município', municipios, supressao: NOTA_SUPRESSAO };
}

/**
 * Soma no navegador com células suprimidas. Sem supressão, a soma exata. Com
 * supressão, o piso: visível + 1 por célula suprimida (cada uma vale 1 ou 2), que
 * a ficha mostra como "pelo menos k" (`temSuprimida`). Uma única célula, toda
 * suprimida, fica null ("<3"). Sem parcelas, 0.
 */
export function somaSup(valores) {
  let total = 0;
  let visiveis = 0;
  let suprimidas = 0;
  for (const v of valores) {
    if (v === null) suprimidas += 1;
    else if (v !== undefined) { total += Number(v) || 0; visiveis += 1; }
  }
  if (suprimidas === 1 && !visiveis) return null;
  return total + suprimidas;
}
export const temSuprimida = (valores) => valores.some((v) => v === null);

/** Quantas células cada transformação suprimiu (log do build). */
export function contarSuprimidas(antes, depois) {
  let n = 0;
  const anda = (a, b) => {
    if (typeof a === 'number' && b === null) n += 1;
    else if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of Object.keys(b)) anda(a[k], b[k]);
  };
  anda(antes, depois);
  return n;
}
