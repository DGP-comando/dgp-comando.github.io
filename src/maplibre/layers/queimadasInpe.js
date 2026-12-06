// src/maplibre/layers/queimadasInpe.js
//
// Focos de calor do INPE (Programa Queimadas), todos os satélites, últimos
// 7 dias, ao vivo do WFS do TerraBrasilis (src/data/queimadasInpe.js). Cor =
// idade do foco. Complementa a camada da NASA FIRMS no mesmo grupo: o INPE
// traz GOES-19 (revisita de 10 min), FRP, risco de fogo e dias sem chuva.
// Um fogo gera vários focos; a contagem comparável (satélite de referência)
// fica nas fichas municipal e regional.

import { fetchFocosEstado, JANELA_MAPA_DIAS } from '../../data/queimadasInpe.js';
import { defineLayer, fmtCoord, fmtDateTime, fmtNum, tipCard } from '../kit.js';

const SRC = 'dg-queimadas-inpe';
const H = 3_600_000;

export const CLASSES = Object.freeze([
  { key: 'h24', label: 'últimas 24 h', color: '#ef4444', ateH: 24 },
  { key: 'h48', label: '24 a 48 h', color: '#f97316', ateH: 48 },
  { key: 'd7', label: '2 a 7 dias', color: '#facc15', ateH: Infinity },
]);
const classeDaIdade = (idadeH) => CLASSES.find((c) => idadeH < c.ateH).key;
const cor = ['match', ['get', 'classe'], ...CLASSES.flatMap((c) => [c.key, c.color]), '#94a3b8'];
const TOM = { h24: 'alert', h48: 'warn', d7: 'info' };

export function queimadasInpeTooltip(p) {
  const classe = CLASSES.find((c) => c.key === p.classe);
  return tipCard({
    icon: '🔥',
    title: p.municipio || 'Foco de calor',
    subtitle: 'Foco de calor (satélite) · INPE',
    badge: classe ? { text: classe.label.toUpperCase(), tone: TOM[classe.key] } : null,
    rows: [
      ['Detecção', p.ms ? `${fmtDateTime(p.ms)} (Brasília)` : ''],
      ['Satélite', p.satelite],
      ['Potência radiativa (FRP)', p.frp != null ? fmtNum(p.frp, p.frp >= 10 ? 0 : 1, 'MW') : ''],
      ['Risco de fogo', p.risco != null ? fmtNum(p.risco, 2) : ''],
      ['Dias sem chuva', p.diasSemChuva != null ? fmtNum(p.diasSemChuva, 0) : ''],
      ['Precipitação', p.precipitacao != null ? fmtNum(p.precipitacao, 1, 'mm') : ''],
      ['Bioma', p.bioma],
      ['Coordenadas', fmtCoord(p.lat, p.lon, 4)],
    ],
    note: 'Um mesmo fogo pode gerar vários focos. Resumo comparável na ficha do município',
    source: 'INPE · Programa Queimadas',
  });
}

let contagem = null;

export const queimadasInpeLayer = defineLayer({
  id: 'datageo-queimadas-inpe',
  name: 'Focos de calor INPE (Programa Queimadas)',
  category: 'Ambiente',
  icon: '🔥',
  source: 'INPE · Programa Queimadas',
  refreshMs: 10 * 60_000,
  sources: { [SRC]: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, generateId: true } },
  layers: [{
    id: `${SRC}-pt`,
    type: 'circle',
    source: SRC,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 12, 7],
      'circle-color': cor,
      'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#fde047', '#0f172a'],
      'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2.5, 0.8],
    },
  }],
  interactive: [`${SRC}-pt`],
  hoverState: SRC,
  legendFilter: 'classe',
  async load(ctx) {
    const { focos, truncado, parcial, agoraMs } = await fetchFocosEstado({ tipo: 'todosats', dias: JANELA_MAPA_DIAS });
    const features = focos.map((f) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
      // Sem chaves nulas: alguns caminhos do MapLibre as devolvem como texto "null".
      properties: { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null)), classe: classeDaIdade((agoraMs - f.ms) / H) },
    }));
    contagem = Object.fromEntries(CLASSES.map((c) => [c.key, features.filter((f) => f.properties.classe === c.key).length]));
    ctx.setData(SRC, { type: 'FeatureCollection', features });
    const info = `${JANELA_MAPA_DIAS} dias · todos os satélites`;
    return { count: features.length, info: truncado || parcial ? `${info} · consulta ao INPE incompleta` : info };
  },
  tooltip: (p) => queimadasInpeTooltip(p),
  rowControls: () => ({ legend: CLASSES.map((c) => ({ key: c.key, label: c.label, color: c.color, count: contagem?.[c.key] ?? '' })) }),
});

export default [queimadasInpeLayer];
