// src/data/queimadasInpe.js
//
// Focos de calor do INPE (Programa Queimadas) lidos ao vivo do WFS público do
// TerraBrasilis (CORS aberto, sem chave). Duas camadas do INPE:
//   - `_todosats`: todos os satélites. Um mesmo fogo gera vários focos (o
//     GOES revisita a cada 10 min), então é retrato operacional, não contagem
//     de queimadas;
//   - `_satref`: só o satélite de referência do INPE, a série comparável entre
//     anos e recortes. É o número de destaque das fichas.
// Filtro do PR: id_1 = 41 (código IBGE da UF); id_2 é o código IBGE do
// município. Ausente vem como null ou -999 (risco de fogo, dias sem chuva...).
//
// A camada do ano corrente é `focos_ano_atual_br_*`; quando a janela começa no
// ano anterior, soma `focos_<ano>_br_*`, que pode ainda não existir na virada
// (falha tolerada, segue só com o ano corrente).

const WFS = 'https://terrabrasilis.dpi.inpe.br/queimadas/geoserver/ows';
const CAMPOS = 'foco_id,data_hora_gmt,satelite,municipio,id_2,frp,risco_fogo,numero_dias_sem_chuva,precipitacao,bioma,geometria';
const UF_PR = 41;
const TTL_MS = 10 * 60_000;
const DIA_MS = 86_400_000;
export const JANELA_FICHA_DIAS = 30;
export const JANELA_MAPA_DIAS = 7;
// ponytail: a ficha espera o Promise.all de todas as bases; a consulta de todos
// os satélites por recorte leva 3-7 s no INPE e é cortada aqui (a seção mostra
// só o satélite de referência). Subir se o INPE ficar mais lento.
const TIMEOUT_FICHA_MS = 8_000;
// Estado inteiro na seca de 2024 (29 mil focos em 30 dias) levou 22 s.
const TIMEOUT_ESTADO_MS = 45_000;

/** Camadas WFS que cobrem a janela [desdeMs, agoraMs]. `tipo`: 'todosats' | 'satref'. */
export function camadasDoPeriodo(tipo, desdeMs, agoraMs = Date.now()) {
  const anoDesde = new Date(desdeMs).getUTCFullYear();
  const anoAgora = new Date(agoraMs).getUTCFullYear();
  const camadas = [`dados_abertos:focos_ano_atual_br_${tipo}`];
  for (let ano = anoAgora - 1; ano >= anoDesde; ano -= 1) camadas.push(`dados_abertos:focos_${ano}_br_${tipo}`);
  return camadas;
}

export function wfsUrl(camada, cql) {
  const q = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: camada,
    outputFormat: 'application/json',
    propertyName: CAMPOS,
    CQL_FILTER: cql,
  });
  return `${WFS}?${q}`;
}

/** Número válido ou null (null, texto, NaN e os sentinelas negativos do INPE). */
const valor = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
/** "SÃO JOSÉ DOS PINHAIS" -> "São José dos Pinhais". */
export function nomeProprio(nome) {
  return String(nome ?? '')
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1)))
    .join(' ');
}

/** Feição GeoJSON do WFS -> foco plano. null sem coordenada ou data. */
export function normalizarFoco(f) {
  const p = f?.properties ?? {};
  const [lon, lat] = f?.geometry?.coordinates ?? [];
  const ms = Date.parse(p.data_hora_gmt ?? '');
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(ms)) return null;
  return {
    id: String(p.foco_id ?? f.id ?? `${lon},${lat},${ms}`),
    lon,
    lat,
    ms,
    satelite: String(p.satelite ?? ''),
    municipio: nomeProprio(p.municipio),
    ibge: p.id_2 == null ? '' : String(p.id_2),
    frp: valor(p.frp),
    risco: valor(p.risco_fogo),
    diasSemChuva: valor(p.numero_dias_sem_chuva),
    precipitacao: valor(p.precipitacao),
    bioma: String(p.bioma ?? ''),
  };
}

async function getJson(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`INPE WFS: HTTP ${r.status}`);
  return r.json();
}

/**
 * Focos do PR na janela, das camadas do período. Lança se a camada do ano
 * corrente falhar; a do ano anterior é opcional (`parcial` se faltar).
 * `filtro` é CQL extra. Sem `signal`, corta em TIMEOUT_ESTADO_MS.
 */
export async function consultarFocos({ tipo, dias, filtro = '', agoraMs = Date.now(), signal = AbortSignal.timeout(TIMEOUT_ESTADO_MS) } = {}) {
  const desdeMs = agoraMs - dias * DIA_MS;
  const desde = new Date(desdeMs).toISOString().slice(0, 19) + 'Z';
  const cql = [`id_1=${UF_PR}`, `data_hora_gmt>='${desde}'`, filtro].filter(Boolean).join(' AND ');
  const camadas = camadasDoPeriodo(tipo, desdeMs, agoraMs);
  const res = await Promise.allSettled(camadas.map((c) => getJson(wfsUrl(c, cql), signal)));
  if (res[0].status === 'rejected') throw res[0].reason;
  const vistos = new Set();
  const focos = [];
  let truncado = false;
  let parcial = false;
  res.forEach((r, i) => {
    if (r.status === 'rejected') {
      parcial = true;
      console.warn(`[DataGeo:INPE] ${camadas[i]} indisponível:`, r.reason?.message);
      return;
    }
    const { features = [], numberMatched, numberReturned } = r.value ?? {};
    if (Number.isFinite(numberMatched) && Number.isFinite(numberReturned) && numberMatched > numberReturned) truncado = true;
    for (const f of features) {
      const foco = normalizarFoco(f);
      if (!foco || foco.ms < desdeMs || vistos.has(foco.id)) continue;
      vistos.add(foco.id);
      focos.push(foco);
    }
  });
  focos.sort((a, b) => b.ms - a.ms);
  return { focos, truncado, parcial, desdeMs, agoraMs };
}

const _cache = new Map();
/** Mesma consulta compartilhada por 10 min (camada, ficha e regional); falha não fica em cache. */
function emCache(chave, carregar) {
  const hit = _cache.get(chave);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promessa;
  const promessa = carregar().catch((err) => {
    if (_cache.get(chave)?.promessa === promessa) _cache.delete(chave);
    throw err;
  });
  _cache.set(chave, { at: Date.now(), promessa });
  return promessa;
}

/** Estado inteiro, para a camada do mapa (todos os satélites) e o destaque das fichas (referência). */
export function fetchFocosEstado({ tipo = 'todosats', dias = JANELA_MAPA_DIAS, timeoutMs = TIMEOUT_ESTADO_MS } = {}) {
  return emCache(`estado:${tipo}:${dias}`, () => consultarFocos({ tipo, dias, signal: AbortSignal.timeout(timeoutMs) }));
}

const contarDesde = (focos, ms) => focos.filter((f) => f.ms >= ms).length;
const maximo = (focos, campo) => {
  const vs = focos.map((f) => f[campo]).filter((v) => v !== null);
  return vs.length ? Math.max(...vs) : null;
};

/**
 * Resumo do recorte (um município ou uma regional) para a ficha.
 * `ref` e `todos`: resultados de consultarFocos (ou null se falharam).
 */
export function resumirFocos({ ref, todos }, ibges, agoraMs = Date.now()) {
  if (!ref && !todos) return null;
  const alvo = new Set((ibges ?? []).map(String));
  const doRecorte = (r) => (r ? r.focos.filter((f) => alvo.has(f.ibge)) : null);
  const fRef = doRecorte(ref);
  const fTodos = doRecorte(todos);
  const d7 = agoraMs - 7 * DIA_MS;
  const out = { dias: JANELA_FICHA_DIAS, regional: alvo.size > 1, ref: null, todos: null, municipios: [] };
  if (fRef) {
    out.ref = {
      d7: contarDesde(fRef, d7),
      d30: fRef.length,
      satelite: ref.focos[0]?.satelite || '',
      incompleto: Boolean(ref.truncado || ref.parcial),
    };
  }
  if (fTodos) {
    const ultimo = fTodos[0] ?? null; // ordenados do mais recente
    out.todos = {
      h48: contarDesde(fTodos, agoraMs - 2 * DIA_MS),
      d7: contarDesde(fTodos, d7),
      d30: fTodos.length,
      ultimo: ultimo ? { ms: ultimo.ms, municipio: ultimo.municipio, satelite: ultimo.satelite } : null,
      frpMax: maximo(fTodos, 'frp'),
      riscoMax: maximo(fTodos, 'risco'),
      diasSemChuvaMax: maximo(fTodos, 'diasSemChuva'),
      incompleto: Boolean(todos.truncado || todos.parcial),
    };
  }
  if (out.regional) {
    const base = fTodos ?? fRef;
    const porIbge = new Map();
    for (const f of base) {
      const a = porIbge.get(f.ibge) ?? { ibge: f.ibge, nome: f.municipio, n: 0 };
      a.n += 1;
      porIbge.set(f.ibge, a);
    }
    out.municipios = [...porIbge.values()].sort((a, b) => b.n - a.n).slice(0, 3);
  }
  return out;
}

/**
 * Resumo para a ficha municipal ou regional. Nunca lança: a ficha segue sem a
 * seção. Referência = estado inteiro em cache (rápido, ~0,5 s); todos os
 * satélites = só os municípios do recorte. As duas com timeout.
 */
export async function getQueimadasInpe(ibges) {
  const lista = (ibges ?? []).map((c) => Number(c)).filter(Number.isFinite);
  if (!lista.length) return null;
  const [ref, todos] = await Promise.allSettled([
    fetchFocosEstado({ tipo: 'satref', dias: JANELA_FICHA_DIAS, timeoutMs: TIMEOUT_FICHA_MS }),
    emCache(`recorte:${[...lista].sort().join(',')}`, () =>
      consultarFocos({
        tipo: 'todosats',
        dias: JANELA_FICHA_DIAS,
        filtro: `id_2 IN (${lista.join(',')})`,
        signal: AbortSignal.timeout(TIMEOUT_FICHA_MS),
      })),
  ]);
  for (const r of [ref, todos]) {
    if (r.status === 'rejected') console.warn('[DataGeo:ficha] INPE Queimadas:', r.reason?.message);
  }
  return resumirFocos(
    { ref: ref.status === 'fulfilled' ? ref.value : null, todos: todos.status === 'fulfilled' ? todos.value : null },
    lista,
  );
}
