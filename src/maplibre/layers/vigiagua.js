// src/maplibre/layers/vigiagua.js
//
// Pontos de captação de água para consumo humano do SISAGUA (VIGIAGUA,
// Ministério da Saúde), último ano do cadastro (scripts/build_vigiagua.py).
// Só SAA (sistemas, rede pública) e SAC (soluções coletivas); SAI é um
// domicílio e fica fora do mapa (LGPD), só nas contagens da ficha. Cor =
// forma e tipo de captação; ponto vazado = sem outorga declarada.

import { defineLayer, fmtNum, tipCard } from '../kit.js';

const SRC = 'dg-vigiagua';
const URL_PONTOS = '/data/vigiagua-captacao-pr.geojson';

export const CLASSES = Object.freeze([
  { key: 'SAA-sup', label: 'SAA · superficial', color: '#38bdf8' },
  { key: 'SAA-sub', label: 'SAA · subterrânea', color: '#6366f1' },
  { key: 'SAC-sup', label: 'SAC · superficial', color: '#34d399' },
  { key: 'SAC-sub', label: 'SAC · subterrânea', color: '#f59e0b' },
]);
const FORMA = { SAA: 'Sistema de abastecimento (SAA)', SAC: 'Solução alternativa coletiva (SAC)' };
const cor = ['match', ['get', 'classe'], ...CLASSES.flatMap((c) => [c.key, c.color]), '#94a3b8'];
const semOutorga = ['==', ['get', 'outorga'], 0];

export function vigiaguaTooltip(p) {
  return tipCard({
    icon: '🚰',
    title: p.solucao || FORMA[p.forma] || 'Ponto de captação',
    subtitle: [p.ponto, p.instituicao].filter(Boolean).join(' · '),
    badge: { text: p.tipo === 'sup' ? 'superficial' : 'subterrânea', tone: 'ok' },
    rows: [
      ['Forma', FORMA[p.forma] ?? p.forma],
      [p.tipo === 'sup' ? 'Manancial' : 'Captação', p.manancial ?? ''],
      ['Vazão captada', p.vazao != null ? `${fmtNum(p.vazao, 2)} L/s` : ''],
      p.outorga === 0 ? ['Outorga', 'não declarada', 'warn'] : ['Outorga', p.outorga === 1 ? 'declarada' : ''],
    ],
    note: 'Qualidade da água do município na ficha (clique no município)',
    source: 'Ministério da Saúde · SISAGUA/VIGIAGUA',
  });
}

let contagem = null;
let ano = null;

export const vigiaguaLayer = defineLayer({
  id: 'datageo-vigiagua',
  name: 'Captação para consumo humano (VIGIAGUA)',
  category: 'Recursos hídricos',
  icon: '🚰',
  source: 'Ministério da Saúde · SISAGUA/VIGIAGUA',
  sources: { [SRC]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, generateId: true } },
  layers: [{
    id: `${SRC}-pt`,
    type: 'circle',
    source: SRC,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, ['case', ['==', ['get', 'forma'], 'SAA'], 3, 2], 12, 7],
      'circle-color': ['case', semOutorga, 'rgba(0,0,0,0)', cor],
      'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#fde047', ['case', semOutorga, cor, '#0f172a']],
      'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.5, semOutorga, 1.5, 0.8],
    },
  }],
  interactive: [`${SRC}-pt`],
  hoverState: SRC,
  legendFilter: 'classe',
  async load(ctx) {
    const r = await fetch(URL_PONTOS);
    if (!r.ok) throw new Error(`${URL_PONTOS}: HTTP ${r.status}`);
    const dados = await r.json();
    ano = dados.ano;
    const features = dados.features.map((f) => ({
      ...f, properties: { ...f.properties, classe: `${f.properties.forma}-${f.properties.tipo}` },
    }));
    contagem = Object.fromEntries(CLASSES.map((c) => [c.key, features.filter((f) => f.properties.classe === c.key).length]));
    ctx.setData(SRC, { type: 'FeatureCollection', features });
    return { count: features.length, info: `cadastro ${ano} · SAI (domicílios) só nas fichas · vazado = sem outorga` };
  },
  tooltip: (p) => vigiaguaTooltip(p),
  rowControls: () => ({ legend: CLASSES.map((c) => ({ ...c, count: contagem?.[c.key] ?? '' })) }),
});

export default [vigiaguaLayer];
