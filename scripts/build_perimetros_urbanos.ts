// Gera public/data/perimetros-urbanos-pr.geojson: perímetros urbanos legais
// (sedes, distritos, vilas rurais, áreas industriais) dos 399 municípios do PR.
//
// Fonte: Paraná Interativo (Paranacidade/SECID-PR), serviço público
// BaseDadosParanaInterativo/Perimetro_Urbano/MapServer, camada 0, sem login.
// O servidor devolve o GeoJSON já em WGS84 (outSR=4326) e simplificado
// (maxAllowableOffset ~3 m), com 5 casas decimais (~1 m).
//
// Uso:  bun scripts/build_perimetros_urbanos.ts
// Rodar de novo quando o Paraná Interativo atualizar o serviço (último: 2026-03).

const SERVICO =
  'https://paranainterativo.pr.gov.br/interativo2/rest/services/BaseDadosParanaInterativo/Perimetro_Urbano/MapServer/0';
const SAIDA = new URL('../public/data/perimetros-urbanos-pr.geojson', import.meta.url);
const POR_PAGINA = 250;

// Campo do serviço -> propriedade curta na camada (o resto fica de fora).
const CAMPOS = {
  CdPerimetroUrbano_A: 'id',
  NmPerimetroUrbano: 'nome',
  Lei: 'lei',
  CdMunicipioIBGE: 'ibge',
  NmMunicipio: 'municipio',
  AreaHa: 'area_ha',
  ExtensaoEmMetros: 'vias_m',
  P_ComRevestimento: 'pav',
  P_ComIluminacao: 'ilum',
  P_ComRedeAbstDeAgua: 'agua',
  P_ComRedeColetaEsgoto: 'esgoto',
  P_ComRedeDrenagem: 'drenagem',
  QtEquipamentosIntegrados: 'equip',
} as const;

type Feature = { type: 'Feature'; geometry: unknown; properties: Record<string, unknown> };

async function pagina(offset: number): Promise<Feature[]> {
  const q = new URLSearchParams({
    where: '1=1',
    outFields: Object.keys(CAMPOS).join(','),
    outSR: '4326',
    geometryPrecision: '5',
    maxAllowableOffset: '0.00003',
    orderByFields: 'OBJECTID',
    resultOffset: String(offset),
    resultRecordCount: String(POR_PAGINA),
    f: 'geojson',
  });
  for (let tentativa = 1; ; tentativa++) {
    try {
      const resp = await fetch(`${SERVICO}/query?${q}`, { signal: AbortSignal.timeout(120_000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const j = await resp.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j.features as Feature[];
    } catch (e) {
      if (tentativa >= 4) throw e;
      console.warn(`página ${offset}: ${e}; tentando de novo`);
      await Bun.sleep(2000 * tentativa);
    }
  }
}

const arred = (v: unknown, casas = 1) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10 ** casas) / 10 ** casas : null;

function limpa(f: Feature): Feature {
  const props: Record<string, unknown> = {};
  for (const [origem, destino] of Object.entries(CAMPOS)) {
    const v = f.properties[origem];
    props[destino] = typeof v === 'string' ? v.trim() || null : v ?? null;
  }
  for (const k of ['area_ha', 'pav', 'ilum', 'agua', 'esgoto', 'drenagem']) props[k] = arred(props[k]);
  props.vias_m = arred(props.vias_m, 0);
  return { type: 'Feature', geometry: f.geometry, properties: props };
}

const resp = await fetch(`${SERVICO}/query?where=1%3D1&returnCountOnly=true&f=json`);
const { count } = (await resp.json()) as { count: number };
const feicoes: Feature[] = [];
for (let off = 0; off < count; off += POR_PAGINA) feicoes.push(...(await pagina(off)).map(limpa));

const semGeom = feicoes.filter((f) => !f.geometry).length;
const municipios = new Set(feicoes.map((f) => f.properties.ibge)).size;
if (feicoes.length !== count) throw new Error(`esperava ${count} perímetros, vieram ${feicoes.length}`);
if (municipios < 399) throw new Error(`só ${municipios} municípios`);

const geojson = {
  type: 'FeatureCollection',
  metadata: {
    fonte: 'Paraná Interativo (Paranacidade/SECID-PR) · Perimetro_Urbano',
    url: SERVICO,
    gerado_em: new Date().toISOString(),
    nota: 'Percentuais (pav, ilum, agua, esgoto, drenagem) = % da extensão de vias do perímetro com o serviço; null = sem levantamento.',
  },
  features: feicoes.filter((f) => f.geometry),
};
await Bun.write(SAIDA, JSON.stringify(geojson));
const kb = Math.round((await Bun.file(SAIDA).size) / 1024);
console.log(`${geojson.features.length} perímetros, ${municipios} municípios, ${semGeom} sem geometria, ${kb} KB`);
