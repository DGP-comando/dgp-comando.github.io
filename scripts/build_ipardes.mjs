#!/usr/bin/env node
// scripts/build_ipardes.mjs
//
// Indicadores municipais do IPARDES (BDEweb) para a ficha e as camadas:
//   public/data/ipardes-municipios.json      {geradoEm, fonte, assuntos, municipios: {ibge: {...}}}
//   public/data/regionalizacoes/<chave>.geojson  12 regionalizações oficiais (dissolve dos 399 municípios)
//
// A BDE do IPARDES é publicada como pastas do Tableau Public com acesso aos
// dados liberado: cada aba sai em CSV por GET, sem chave
//   https://public.tableau.com/views/<Pasta>/<Aba>.csv?:showVizHome=no[&Ano=2023,2024]
// (sem `:showVizHome=no` a resposta é 404). Não é API oficial: se o IPARDES
// renomear uma aba, o coletor falha alto com o nome dela.
// O CSV não traz código IBGE: o join passa pela aba GrafiaeCdigoIBGE.
// Uso livre com citação: "Fonte: <origem> - Extraído da BDEweb/IPARDES".
//
// Uso:  node scripts/build_ipardes.mjs        (ou bun)
// Rodar de novo quando o IPARDES atualizar a BDE (as pastas mudam ao longo do ano).

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  arred, chaveNome, csvObjetos, numeroBr, porMunicipio, porPrefixo, seriePorMunicipio,
} from '../src/data/ipardesParse.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(RAIZ, 'public/data/ipardes-municipios.json');
const OUT_REG = path.join(RAIZ, 'public/data/regionalizacoes');
const MUNICIPIOS = path.join(RAIZ, 'public/data/municipios-pr.geojson');
const BASE = 'https://public.tableau.com/views';

/** Regionalizações da aba Regionalizaes: rótulo do IPARDES -> chave curta. */
export const REGIONALIZACOES = Object.freeze({
  rgi: 'Regiões Geográficas Imediatas (RGI) (IBGE)',
  rgint: 'Regiões Geográficas Intermediárias (RGInt) (IBGE)',
  mrg: 'Microrregiões Geográfica (MRG) (IBGE)',
  rm: 'Regiões Metropolitanas',
  seab: 'Núcleos Regionais de Agricultura (SEAB)',
  sedef: 'Núcleos Regionais de Desenvolvimento Social e Família (SEDEF)',
  nre: 'Núcleos Regionais de Educação (NRE) (SEED)',
  ra: 'Regiões Administrativas (RA) (Casa Civil)',
  rgeo: 'Regiões Geográficas (Lei Estadual nº 15.825/08)',
  rs: 'Regionais de Saúde (RS) (SESA)',
  bacia: 'Bacias e Sub-bacias Hidrográficas',
  comarca: 'Comarcas / Foros (Tribunal de Justiça)',
});

async function baixar(aba, anos = null) {
  const url = `${BASE}/${aba}.csv?:showVizHome=no${anos ? `&Ano=${anos.join(',')}` : ''}`;
  for (let tentativa = 1; ; tentativa++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'datageo-pr-coletor' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const linhas = csvObjetos(await r.text());
      if (!linhas.length) throw new Error('CSV vazio');
      return linhas;
    } catch (err) {
      if (tentativa >= 3) throw new Error(`${aba}: ${err.message}`);
      await new Promise((res) => setTimeout(res, 2000 * tentativa));
    }
  }
}

const anosAte = (fim, n) => Array.from({ length: n }, (_, i) => fim - n + 1 + i);
const ANO = new Date().getFullYear();

// Abas: [chave, pasta/aba, anos pedidos (null = o último publicado)]
const ABAS = [
  ['ipdm', 'ndicedeDesempenhoMunicipal_BD/IPDM'],
  ['pib', 'PIBeVAF_BD/PIB', anosAte(ANO, 8)],
  ['pop', 'Demografia_BD/PopulaoEstimada-IBGE', anosAte(ANO, 8)],
  ['emprego', 'Trabalho_BD/Empregos-SeesdaCNAE'],
  ['remuneracao', 'Trabalho_BD/RemuneraoMdia'],
  ['idhm', 'IndicadoresdeDesenvolvimentoHumano_BD/IDH-M'],
  ['pobreza', 'IndicadoresdeDesenvolvimentoHumano_BD/TaxadePobreza'],
  ['receitas', 'FinanasPblicas_BD/Receitas', anosAte(ANO, 3)],
  ['despesas', 'FinanasPblicas_BD/Despesas', anosAte(ANO, 3)],
  ['fpm', 'FinanasPblicas_BD/FPM'],
  ['mortalidade', 'IndicadoresdeSade_BD/TaxadeMortalidade', anosAte(ANO, 4)],
  ['ideb', 'IndicadoresEducacionais_BD/IDEB', anosAte(ANO, 7)],
  ['alfab', 'IndicadoresEducacionais_BD/TaxadeAlfabetizao'],
  ['abandono', 'IndicadoresEducacionais_BD/TaxadeAbandono', anosAte(ANO, 3)],
  ['agua', 'Saneamento_BD/Abastecimentodegua'],
  ['esgoto', 'Saneamento_BD/AtendimentodeEsgoto'],
  ['prodValor', 'Agropecuria_BD/ProduoAgrcola_Valor'],
  ['prodArea', 'Agropecuria_BD/ProduoAgrcola_reaColhida'],
  ['rebanho', 'Agropecuria_BD/PecuriaeAves'],
  ['estab', 'Agropecuria_BD/Estabelecimentos'],
  ['projecao', 'Demografia_BD/PopulaoProjetada', [2025, 2030, 2040, 2050]],
];

/** Nome do município -> código IBGE (aba GrafiaeCdigoIBGE + os nomes do GeoJSON). */
async function tabelaIbge() {
  const linhas = await baixar('CaracterizaodoTerritrio_BD/GrafiaeCdigoIBGE');
  const mapa = new Map();
  for (const l of linhas) {
    if (l['Variável'] !== 'Código IBGE') continue;
    const cod = String(numeroBr(l['Valores de campo da tabela dinâmica']) ?? l['Valores de campo da tabela dinâmica']).replace(/\D/g, '');
    if (cod.length === 7) mapa.set(chaveNome(l['Município']), cod);
  }
  const geo = JSON.parse(readFileSync(MUNICIPIOS, 'utf8'));
  for (const f of geo.features) mapa.set(chaveNome(f.properties.NM_MUN), String(f.properties.CD_MUN));
  if (mapa.size < 399) throw new Error(`tabela IBGE com ${mapa.size} nomes`);
  return { ibgeDe: (nome) => mapa.get(chaveNome(nome)) ?? null, geo };
}

const v = (x) => (x ? x.v : null);
const anoDe = (...xs) => Math.max(0, ...xs.filter(Boolean).map((x) => x.ano ?? 0)) || null;
const semNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== null && x !== undefined));
const algumValor = (o) => Object.entries(o).some(([k, x]) => k !== 'ano' && x !== null && x !== undefined);

/** Nome curto da cultura/seção: tira a unidade "(R$ 1.000,00)", "(ha)" e o prefixo "Seção X: ". */
const nomeCurto = (s) => s.replace(/\s*\((R\$|ha)[^)]*\)\s*$/, '').replace(/^Seção [A-Z]: /, '').trim();

function montar(d, ibge) {
  const get = (k) => d[k]?.porIbge?.[ibge] ?? {};
  const m = {};

  const ip = get('ipdm');
  const ipdm = {
    geral: v(porPrefixo(ip, 'Índice Ipardes')), renda: v(porPrefixo(ip, 'IPDM - Renda')),
    educacao: v(porPrefixo(ip, 'IPDM - Educação')), saude: v(porPrefixo(ip, 'IPDM - Saúde')),
  };
  if (algumValor(ipdm)) m.ipdm = { ano: anoDe(porPrefixo(ip, 'Índice Ipardes')), ...semNulos(ipdm) };

  // População estimada do ano mais próximo (o IBGE não estima no ano do Censo).
  const popSerie = Object.values(d.pop.serie[ibge] ?? {})[0] ?? {};
  const popEm = (ano) => {
    const anos = Object.keys(popSerie).map(Number);
    if (!anos.length) return null;
    const perto = anos.reduce((a, b) => (Math.abs(b - ano) < Math.abs(a - ano) || (Math.abs(b - ano) === Math.abs(a - ano) && b < a) ? b : a));
    return popSerie[perto];
  };
  const popRecente = popEm(9999);

  const pb = get('pib');
  const pibTot = porPrefixo(pb, 'Produto Interno Bruto');
  if (pibTot) {
    const popAno = popEm(pibTot.ano);
    const vab = porPrefixo(pb, 'PIB - Valor Adicionado Bruto');
    m.pib = semNulos({
      ano: pibTot.ano, total: pibTot.v, // R$ 1.000
      pc: popAno ? arred((pibTot.v * 1000) / popAno) : null, // R$ por habitante
      anoVab: vab?.ano ?? null, vab: v(vab), agro: v(porPrefixo(pb, 'PIB - VAB a Preços Básicos na Agropecuária')),
      industria: v(porPrefixo(pb, 'PIB - VAB a Preços Básicos na Indústria')),
      servicos: v(porPrefixo(pb, 'PIB - VAB a Preços Básicos no Comércio')),
      adm: v(porPrefixo(pb, 'PIB - VAB a Preços Básicos na Administração')), impostos: v(porPrefixo(pb, 'PIB - Impostos')),
    });
  }

  const em = get('emprego');
  const tot = em.Total;
  if (tot) {
    const secoes = Object.entries(em).filter(([k]) => k.startsWith('Seção'))
      .map(([k, x]) => [nomeCurto(k), x.v]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const rem = get('remuneracao');
    m.emprego = semNulos({
      ano: tot.ano, total: tot.v, agro: v(porPrefixo(em, 'Seção A')),
      por1000: popRecente ? arred((tot.v / popRecente) * 1000, 1) : null,
      secoes: secoes.slice(0, 5),
      remMedia: v(porPrefixo(rem, 'Total')), remAgro: v(porPrefixo(rem, 'Agropecuária')), anoRem: porPrefixo(rem, 'Total')?.ano ?? null,
    });
  }

  const id = get('idhm');
  const idhGeral = porPrefixo(id, 'Índice de Desenvolvimento Humano Municipal');
  if (idhGeral) {
    const pob = Object.values(get('pobreza'))[0];
    m.idhm = semNulos({
      ano: idhGeral.ano, geral: idhGeral.v, renda: v(porPrefixo(id, 'IDHM - Renda')),
      longevidade: v(id['IDHM - Longevidade']), educacao: v(id['IDHM - Educação']),
      esperancaVida: v(porPrefixo(id, 'IDHM - Longevidade - Esperança')), pobreza: v(pob),
    });
  }

  const rc = get('receitas');
  const dp = get('despesas');
  const recTot = porPrefixo(rc, 'Receitas Municipais - Total');
  if (recTot) {
    const fpm = Object.values(get('fpm'))[0];
    const popAno = popEm(recTot.ano);
    m.financas = semNulos({
      ano: recTot.ano, receita: recTot.v, despesa: v(porPrefixo(dp, 'Despesas Municipais - Total')),
      pessoal: v(porPrefixo(dp, 'Despesas Correntes Municipais - Pessoal')),
      investimentos: v(porPrefixo(dp, 'Despesas de Capital Municipais - Investimentos')),
      tributaria: v(porPrefixo(rc, 'Receitas Correntes Municipais - Receita Tributária')),
      fpm: v(fpm), anoFpm: fpm?.ano ?? null,
      receitaPc: popAno ? arred(recTot.v / popAno) : null,
    });
  }

  const mo = get('mortalidade');
  const inf = porPrefixo(mo, 'Infantil');
  if (inf || porPrefixo(mo, 'Geral')) {
    m.saude = semNulos({
      ano: anoDe(inf, porPrefixo(mo, 'Geral')), mortGeral: v(porPrefixo(mo, 'Geral')),
      mortInfantil: v(inf), mort5: v(porPrefixo(mo, 'Menores de 5')), anoInfantil: inf?.ano ?? null,
    });
  }

  const ib = get('ideb');
  const al = get('alfab');
  const ab = get('abandono');
  const par = (x) => (x ? [x.ano, x.v] : null);
  const edu = semNulos({
    idebAI: par(ib['Ensino Fundamental - Anos Iniciais - Rede Pública']),
    idebAF: par(ib['Ensino Fundamental - Anos Finais - Rede Pública']),
    idebEM: par(ib['Ensino Médio - Rede Pública']),
    alfab: par(porPrefixo(al, '15 anos ou mais')),
    abandEF: par(porPrefixo(ab, 'Ensino Fundamental (%)')), abandEM: par(porPrefixo(ab, 'Ensino Médio')),
  });
  if (Object.keys(edu).length) m.educacao = edu;

  const ag = get('agua');
  const es = get('esgoto');
  const aguaT = porPrefixo(ag, 'Unidades Atendidas - Total');
  if (aguaT) {
    const esgT = porPrefixo(es, 'Unidades Atendidas - Total');
    m.saneamento = semNulos({
      ano: aguaT.ano, agua: aguaT.v, esgoto: v(esgT),
      esgotoSobreAgua: esgT && aguaT.v ? arred((esgT.v / aguaT.v) * 100, 1) : (aguaT.v ? 0 : null),
    });
  }

  const pv = get('prodValor');
  const pa = get('prodArea');
  const culturas = Object.entries(pv).map(([k, x]) => {
    const nome = nomeCurto(k);
    const area = Object.entries(pa).find(([ka]) => nomeCurto(ka) === nome)?.[1]?.v ?? null;
    return [nome, x.v, area, x.ano];
  }).filter(([, val]) => val > 0).sort((a, b) => b[1] - a[1]);
  const rb = get('rebanho');
  const et = get('estab');
  if (culturas.length || Object.keys(rb).length) {
    const anoProd = Math.max(0, ...culturas.map((c) => c[3])) || null;
    const doAno = culturas.filter((c) => c[3] === anoProd);
    m.agro = semNulos({
      ano: anoProd,
      valor: doAno.length ? arred(doAno.reduce((s, c) => s + c[1], 0), 1) : null, // R$ 1.000
      area: doAno.length ? arred(doAno.reduce((s, c) => s + (c[2] ?? 0), 0)) : null, // ha colhidos
      culturas: doAno.slice(0, 6).map(([n, val, area]) => [n, val, area]),
      anoRebanho: anoDe(rb.Bovinos, porPrefixo(rb, 'Galináceos - Total')),
      bovinos: v(rb.Bovinos), suinos: v(porPrefixo(rb, 'Suínos - Total')), galinaceos: v(porPrefixo(rb, 'Galináceos - Total')),
      vacasOrdenhadas: v(rb['Vacas Ordenhadas']), ovinos: v(rb.Ovinos),
      estab: v(porPrefixo(et, 'Estabelecimentos - Quantidade')), estabHa: v(porPrefixo(et, 'Área Total')),
      anoEstab: porPrefixo(et, 'Estabelecimentos - Quantidade')?.ano ?? null,
    });
  }

  const pj = d.projecao.serie[ibge]?.Total;
  if (pj) m.projecao = pj;

  if (d.regioes[ibge]) m.regioes = d.regioes[ibge];
  return m;
}

/** Aba Regionalizaes -> {ibge: {chave: nome}}. */
async function regionalizacoes(ibgeDe) {
  const linhas = await baixar('CaracterizaodoTerritrio_BD/Regionalizaes');
  const chaveDe = Object.fromEntries(Object.entries(REGIONALIZACOES).map(([k, rot]) => [rot, k]));
  const out = {};
  for (const l of linhas) {
    const ibge = ibgeDe(l['Município']);
    const chave = chaveDe[l['Regionalização']];
    const nome = (l['Valores de campo da tabela dinâmica'] ?? '').trim();
    if (ibge && chave && nome) (out[ibge] ??= {})[chave] = nome;
  }
  return out;
}

/** Dissolve dos municípios por regionalização (mapshaper, via bunx). */
function dissolver(geo, regioes) {
  const tmp = path.join(tmpdir(), `ipardes-reg-${process.pid}`);
  mkdirSync(tmp, { recursive: true });
  mkdirSync(OUT_REG, { recursive: true });
  const entrada = path.join(tmp, 'municipios.json');
  const feats = geo.features.map((f) => ({
    ...f, properties: { CD_MUN: String(f.properties.CD_MUN), ...(regioes[String(f.properties.CD_MUN)] ?? {}) },
  }));
  writeFileSync(entrada, JSON.stringify({ type: 'FeatureCollection', features: feats }));
  const bunx = process.platform === 'win32' ? 'bunx.exe' : 'bunx';
  for (const chave of Object.keys(REGIONALIZACOES)) {
    const saida = path.join(OUT_REG, `${chave}.geojson`);
    // -dissolve repara pequenas falhas de topologia entre municípios vizinhos.
    execFileSync(bunx, ['mapshaper', entrada, '-filter', `${chave} != null`, '-dissolve', chave,
      'calc=n=count()', '-rename-fields', `nome=${chave}`,
      '-o', saida, 'format=geojson', 'precision=0.00001'], { stdio: ['ignore', 'ignore', 'inherit'] });
    // Lista de municípios de cada região (a ficha regional soma por ela).
    const gj = JSON.parse(readFileSync(saida, 'utf8'));
    gj.features = gj.features.filter((f) => !/^Demais Munic/i.test(f.properties.nome)); // "fora das RMs" não é região
    for (const f of gj.features) {
      f.properties.ibges = Object.entries(regioes).filter(([, r]) => r[chave] === f.properties.nome).map(([c]) => c).sort();
    }
    writeFileSync(saida, JSON.stringify(gj));
  }
  rmSync(tmp, { recursive: true, force: true });
}

async function main() {
  const { ibgeDe, geo } = await tabelaIbge();
  const d = {};
  const assuntos = {};
  const semCodigo = new Set();
  for (const [chave, aba, anos] of ABAS) {
    const linhas = await baixar(aba, anos ?? null);
    assuntos[chave] = linhas[0]?.Assunto ?? null;
    const r = porMunicipio(linhas, ibgeDe);
    r.semCodigo.forEach((n) => semCodigo.add(n));
    d[chave] = { porIbge: r.porIbge, serie: seriePorMunicipio(linhas, ibgeDe) };
    console.log(`  ${aba.padEnd(58)} ${String(linhas.length).padStart(6)} linhas · ${Object.keys(r.porIbge).length} municípios`);
  }
  if (semCodigo.size) console.warn(`  ! nomes sem código IBGE: ${[...semCodigo].slice(0, 10).join('; ')}`);
  d.regioes = await regionalizacoes(ibgeDe);

  const municipios = {};
  for (const f of geo.features) {
    const ibge = String(f.properties.CD_MUN);
    const m = montar(d, ibge);
    if (Object.keys(m).length) municipios[ibge] = m;
  }
  const n = Object.keys(municipios).length;
  if (n < 395) throw new Error(`só ${n} municípios montados`);
  const cobertura = Object.fromEntries(['ipdm', 'pib', 'emprego', 'idhm', 'financas', 'saude', 'educacao', 'saneamento', 'agro', 'projecao', 'regioes']
    .map((k) => [k, Object.values(municipios).filter((m) => m[k]).length]));
  writeFileSync(OUT, JSON.stringify({
    geradoEm: new Date().toISOString().slice(0, 10),
    fonte: 'BDEweb/IPARDES (public.tableau.com/app/profile/ipardes...)',
    citacao: 'Extraído da BDEweb/IPARDES',
    assuntos, regionalizacoes: REGIONALIZACOES, municipios,
  }));
  console.log(`ipardes-municipios.json: ${n} municípios`, cobertura);
  dissolver(geo, d.regioes);
  console.log(`regionalizacoes/: ${Object.keys(REGIONALIZACOES).length} camadas`);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build_ipardes.mjs')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
