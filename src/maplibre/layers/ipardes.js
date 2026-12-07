// src/maplibre/layers/ipardes.js
//
// Camadas do IPARDES (BDEweb, scripts/build_ipardes.mjs):
//
// 1. Coropléticos municipais: os 399 polígonos de municipios-pr.geojson pintados
//    pelo indicador (5 classes por quantis, legenda com contagem e filtro por
//    classe). Hover: valor, ano e posição no PR; clique abre a ficha. Cada
//    indicador entra na aba do seu tema (Economia e desenvolvimento, Saúde e
//    proteção social, Recursos hídricos).
// 2. Regionalizações oficiais (12, aba "Limites e regiões"): dissolve dos
//    municípios por região, desenhado pela mesma fábrica das regionais do IDR;
//    o clique abre a ficha regional (somas do recorte).

import { openFichaRegiao } from '../../datageoFicha.js';
import { loadIpardes, posicoes } from '../../data/ipardes.js';
import { quantis } from '../../data/ipardesParse.js';
import { linhasAgregado, listaNomes } from '../../data/territoriosSpec.js';
import { defineLayer, EMPTY_FC, fc, fmtInt, fmtNum, tipCard } from '../kit.js';
import { MUNICIPIOS_URL, openMunicipioFicha } from './municipios.js';
import { territorioLayer } from './territorios.js';

const FONTE = 'IPARDES · BDEweb';
const ECONOMIA = 'Economia e desenvolvimento';
const SOCIAL = 'Saúde e proteção social';
const AGUA = 'Recursos hídricos';

// Sequenciais de 5 classes (ColorBrewer YlGnBu e YlOrRd): a mais escura é o extremo
// que o indicador destaca (o maior; em "maior é pior", também o pior).
const PALETA = ['#ffffcc', '#a1dab4', '#41b6c4', '#2c7fb8', '#253494'];
const PALETA_PIOR = ['#ffffb2', '#fecc5c', '#fd8d3c', '#f03b20', '#bd0026'];
const SEM_DADO = '#64748b';

const reais = (v) => (Math.abs(v) >= 1e6 ? `R$ ${fmtNum(v / 1e6, 1)} mi` : `R$ ${fmtInt(Math.round(v))}`);

/**
 * Indicadores com camada: id, nome, aba, ícone, leitor (m -> número), ano
 * (m -> ano), formatação, se maior é pior (paleta) e a chave em RANKEADOS
 * (posição no tooltip).
 */
export const COROPLETICOS = Object.freeze([
  { id: 'ipdm', name: 'IPDM (desempenho municipal)', category: ECONOMIA, icon: '📈', ler: (m) => m.ipdm?.geral, ano: (m) => m.ipdm?.ano, fmt: (v) => fmtNum(v, 3), pos: 'ipdm' },
  { id: 'pib-pc', name: 'PIB per capita', category: ECONOMIA, icon: '💰', ler: (m) => m.pib?.pc, ano: (m) => m.pib?.ano, fmt: reais, pos: 'pibPc' },
  { id: 'vab-agro', name: 'Peso da agropecuária no PIB', category: ECONOMIA, icon: '🌾', ler: (m) => (m.pib?.agro && m.pib?.vab ? (m.pib.agro / m.pib.vab) * 100 : null), ano: (m) => m.pib?.anoVab, fmt: (v) => `${fmtNum(v, 1)}% do VAB` },
  { id: 'emprego', name: 'Empregos formais por mil habitantes', category: ECONOMIA, icon: '👷', ler: (m) => m.emprego?.por1000, ano: (m) => m.emprego?.ano, fmt: (v) => `${fmtNum(v, 1)} por mil hab.`, pos: 'emprego' },
  { id: 'remuneracao', name: 'Remuneração média (RAIS)', category: ECONOMIA, icon: '💵', ler: (m) => m.emprego?.remMedia, ano: (m) => m.emprego?.anoRem, fmt: reais },
  { id: 'receita-pc', name: 'Receita municipal por habitante', category: ECONOMIA, icon: '🏛️', ler: (m) => m.financas?.receitaPc, ano: (m) => m.financas?.ano, fmt: reais, pos: 'receitaPc' },
  { id: 'fpm', name: 'Dependência do FPM', category: ECONOMIA, icon: '🧾', ler: (m) => (m.financas?.fpm && m.financas?.receita ? (m.financas.fpm / m.financas.receita) * 100 : null), ano: (m) => m.financas?.anoFpm, fmt: (v) => `${fmtNum(v, 1)}% da receita`, pior: true },
  { id: 'producao-agricola', name: 'Valor da produção agrícola', category: ECONOMIA, icon: '🚜', ler: (m) => (m.agro?.valor ? m.agro.valor * 1000 : null), ano: (m) => m.agro?.ano, fmt: reais, pos: 'agroValor' },
  { id: 'idhm', name: 'IDH-M (2010)', category: SOCIAL, icon: '🧭', ler: (m) => m.idhm?.geral, ano: (m) => m.idhm?.ano, fmt: (v) => fmtNum(v, 3), pos: 'idhm' },
  { id: 'mortalidade-infantil', name: 'Mortalidade infantil', category: SOCIAL, icon: '👶', ler: (m) => m.saude?.mortInfantil, ano: (m) => m.saude?.anoInfantil, fmt: (v) => `${fmtNum(v, 1)} por mil nascidos vivos`, pior: true, pos: 'mortInfantil' },
  { id: 'ideb', name: 'IDEB anos iniciais (rede pública)', category: SOCIAL, icon: '🎓', ler: (m) => m.educacao?.idebAI?.[1], ano: (m) => m.educacao?.idebAI?.[0], fmt: (v) => fmtNum(v, 1), pos: 'idebAI' },
  { id: 'alfabetizacao', name: 'Alfabetização (15 anos ou mais)', category: SOCIAL, icon: '📖', ler: (m) => m.educacao?.alfab?.[1], ano: (m) => m.educacao?.alfab?.[0], fmt: (v) => `${fmtNum(v, 1)}%` },
  { id: 'projecao', name: 'População projetada 2025-2050', category: SOCIAL, icon: '👥', ler: (m) => (m.projecao?.[2025] && m.projecao?.[2050] ? ((m.projecao[2050] - m.projecao[2025]) / m.projecao[2025]) * 100 : null), ano: () => '2025→2050', fmt: (v) => `${v >= 0 ? '+' : ''}${fmtNum(v, 1)}%` },
  { id: 'esgoto', name: 'Cobertura de esgoto (sobre água)', category: AGUA, icon: '🚰', ler: (m) => m.saneamento?.esgotoSobreAgua, ano: (m) => m.saneamento?.ano, fmt: (v) => `${fmtNum(v, 1)}%` },
]);

let base = null; // {geo, dados}
function carregarBase() {
  base ??= Promise.all([
    fetch(MUNICIPIOS_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`municípios: HTTP ${r.status}`)))),
    loadIpardes(),
  ]).then(([geo, dados]) => ({ geo, dados })).catch((err) => {
    base = null;
    throw err;
  });
  return base;
}

/** Classe (0..n) do valor nas quebras; -1 sem dado. */
export const classeDe = (v, quebras) => (Number.isFinite(v) ? quebras.filter((q) => v >= q).length : -1);

/** Feições com {CD_MUN, NM_MUN, v, c} e a legenda das classes (rótulo da faixa + contagem). */
export function coropletico(geo, municipios, spec) {
  const valores = geo.features.map((f) => {
    const m = municipios?.[String(f.properties.CD_MUN)];
    const v = m ? spec.ler(m) : null;
    return Number.isFinite(v) ? v : null;
  });
  const quebras = quantis(valores.filter((v) => v !== null), 5);
  const cores = spec.pior ? PALETA_PIOR : PALETA;
  const cont = new Array(quebras.length + 1).fill(0);
  let sem = 0;
  const features = geo.features.map((f, i) => {
    const c = classeDe(valores[i], quebras);
    if (c < 0) sem++;
    else cont[c]++;
    return { type: 'Feature', id: i, geometry: f.geometry, properties: { CD_MUN: String(f.properties.CD_MUN), NM_MUN: f.properties.NM_MUN, v: valores[i], c } };
  });
  const limites = [-Infinity, ...quebras, Infinity];
  const legenda = cont.map((n, c) => {
    const [a, b] = [limites[c], limites[c + 1]];
    const label = a === -Infinity ? `abaixo de ${spec.fmt(b)}` : b === Infinity ? `${spec.fmt(a)} ou mais` : `${spec.fmt(a)} a ${spec.fmt(b)}`;
    return { key: c, label, color: cores[Math.round((c * (cores.length - 1)) / Math.max(1, cont.length - 1))], count: n };
  });
  if (sem) legenda.push({ key: -1, label: 'sem dado', color: SEM_DADO, count: sem });
  return { features, legenda, n: valores.length - sem };
}

function camadaCoropletica(spec) {
  const src = `dg-ipardes-${spec.id}`;
  const fill = `${src}-fill`;
  let legenda = [];
  let municipios = null;
  return defineLayer({
    id: `datageo-ipardes-${spec.id}`,
    name: spec.name,
    category: spec.category,
    icon: spec.icon,
    source: FONTE,
    sources: { [src]: { type: 'geojson', data: EMPTY_FC } },
    layers: [{
      id: fill,
      type: 'fill',
      source: src,
      paint: {
        'fill-color': ['to-color', ['get', 'cor'], SEM_DADO], // cor da classe gravada na feição no load
        'fill-opacity': ['case', ['==', ['get', 'c'], -1], 0.25, 0.72],
        'fill-outline-color': 'rgba(15,23,42,0.35)',
      },
    }],
    interactive: [fill],
    hoverYield: true,
    async load(ctx) {
      const { geo, dados } = await carregarBase();
      municipios = dados.municipios;
      const r = coropletico(geo, municipios, spec);
      legenda = r.legenda;
      const cor = Object.fromEntries(legenda.map((l) => [l.key, l.color]));
      ctx.setData(src, fc(r.features.map((f) => ({ ...f, properties: { ...f.properties, cor: cor[f.properties.c] ?? SEM_DADO } }))));
      const anoEx = Object.values(municipios).map(spec.ano).find(Boolean);
      return { count: r.n, info: `${anoEx ? `${anoEx} · ` : ''}5 classes por quantis` };
    },
    rowControls: () => ({ legend: legenda }),
    legendFilter: 'c',
    tooltip: (p) => {
      const m = municipios?.[p.CD_MUN];
      const pos = spec.pos && municipios ? posicoes(municipios, p.CD_MUN)[spec.pos] : null;
      return tipCard({
        icon: spec.icon,
        title: p.NM_MUN,
        subtitle: spec.name,
        rows: [
          ['Valor', Number.isFinite(p.v) ? spec.fmt(p.v) : 'sem dado'],
          ['Ano', m ? String(spec.ano(m) ?? '') : ''],
          ['Posição no PR', pos ? `${fmtInt(pos.pos)}º de ${fmtInt(pos.n)}${spec.pior ? ' (1º = menor)' : ''}` : ''],
        ],
        note: 'Clique para abrir a ficha do município.',
        source: 'Extraído da BDEweb/IPARDES',
      });
    },
    click: (p) => {
      openMunicipioFicha(p.CD_MUN, p.NM_MUN);
    },
  });
}

// ------------------------------------------------------------ regionalizações

/** "Regional de Saúde 18 - Cornélio Procópio" -> "18ª RS · Cornélio Procópio" e afins. */
export function rotuloRegiao(chave, nome) {
  const s = String(nome ?? '');
  const num = s.match(/\b(\d{1,2})\s*-\s*(.+)$/);
  const sigla = { rgi: 'RGI', rgint: 'RGInt', nre: 'NRE', rs: 'RS' }[chave];
  if (sigla && num) return `${sigla} ${Number(num[1])} · ${num[2]}`;
  return s.replace(/^(Núcleo Regional de Agricultura - |Núcleo Regional de |Região Administrativa de |Região Metropolitana de |MRG de |Comarca de |Bacia d[aoe]s? )/, '');
}

export const REGIONALIZACOES = Object.freeze([
  { chave: 'rs', name: 'Regionais de Saúde (SESA)', icon: '🏥', cor: '#f87171', fonte: 'SESA · IPARDES' },
  { chave: 'nre', name: 'Núcleos Regionais de Educação', icon: '🏫', cor: '#fbbf24', fonte: 'SEED · IPARDES' },
  { chave: 'seab', name: 'Núcleos Regionais da SEAB', icon: '🌾', cor: '#a3e635', fonte: 'SEAB · IPARDES' },
  { chave: 'sedef', name: 'Núcleos Regionais da SEDEF', icon: '🤲', cor: '#f9a8d4', fonte: 'SEDEF · IPARDES' },
  { chave: 'ra', name: 'Regiões Administrativas', icon: '🏢', cor: '#c4b5fd', fonte: 'Casa Civil · IPARDES' },
  { chave: 'rgeo', name: 'Regiões Geográficas (Lei 15.825/08)', icon: '🧭', cor: '#fdba74', fonte: 'Lei Estadual 15.825/08 · IPARDES' },
  { chave: 'rgint', name: 'Regiões Intermediárias (IBGE)', icon: '🗺️', cor: '#67e8f9', fonte: 'IBGE · IPARDES' },
  { chave: 'rgi', name: 'Regiões Imediatas (IBGE)', icon: '🗺️', cor: '#5eead4', fonte: 'IBGE · IPARDES' },
  { chave: 'mrg', name: 'Microrregiões (IBGE, antigas)', icon: '🗺️', cor: '#93c5fd', fonte: 'IBGE · IPARDES' },
  { chave: 'rm', name: 'Regiões Metropolitanas', icon: '🏙️', cor: '#e879f9', fonte: 'IPARDES' },
  { chave: 'bacia', name: 'Bacias hidrográficas (IPARDES)', icon: '💧', cor: '#38bdf8', fonte: 'IPARDES' },
  { chave: 'comarca', name: 'Comarcas (TJPR)', icon: '⚖️', cor: '#d6d3d1', fonte: 'TJPR · IPARDES' },
]);

const regiaoTooltip = (r) => (p, x) => tipCard({
  icon: r.icon,
  title: rotuloRegiao(r.chave, p.nome),
  subtitle: `${r.name} · ${p.nome}`,
  rows: [
    ['Municípios', fmtInt(p.ibges?.length ?? p.n ?? 0)],
    ...linhasAgregado(p.ibges ?? [], x),
    ['Membros', listaNomes(p.ibges ?? [], x?.nomes, 16)],
  ],
  note: 'Clique para a ficha com as somas da região.',
  source: r.fonte,
});

const camadasRegiao = REGIONALIZACOES.map((r) => territorioLayer({
  id: `datageo-reg-${r.chave}`,
  category: 'Limites e regiões',
  name: r.name,
  icon: r.icon,
  source: r.fonte,
  url: `/data/regionalizacoes/${r.chave}.geojson`,
  cssColor: r.cor,
  fillAlpha: 0.05,
  labelOf: (p) => rotuloRegiao(r.chave, p.nome),
  labelMaxDist: r.chave === 'comarca' ? 600_000 : 1_800_000,
  tooltipOf: regiaoTooltip(r),
  agregaMunicipios: true,
}, {
  onClick: (p) => openFichaRegiao({
    nome: rotuloRegiao(r.chave, p.nome),
    meta: `${r.name} · ${fmtInt(p.ibges?.length ?? 0)} municípios`,
    ibges: p.ibges ?? [],
  }),
}));

export default [...COROPLETICOS.map(camadaCoropletica), ...camadasRegiao];
