// src/data/datageoClient.js
//
// Cliente PostgREST do DataGeo PR (Supabase do c2-parana). Toda camada
// DataGeo passa por aqui — nenhuma fala com o Supabase por conta propria.
//
// Le direto do browser com o JWT do usuario logado (datageoAuth.js; RLS da
// migration 045 do c2 exige app_metadata.datageo). Sem sessao cai na anon
// key, que nao le mais nada.

import { cachedSource } from './sourceCache.js';
import {
  SERVER_GRID_MAX_AGE_MS,
  classifyStoredGrid,
  isRetryableWeatherStatus,
  parseServerGrid,
  readStoredGrid,
  writeStoredGrid,
} from './weatherGridStore.js';
import { createPool } from './fetchPool.js';
import { SUPABASE_URL, authHeaders, temSessao } from './datageoAuth.js';
import { registrar } from './acessoLog.js';
import { semPrivado } from './acessoExterno.js';

const PRIVADO = '/privado/';
// Única pasta do bucket que o externo lê (migration 060 do c2-parana): os
// resumos com supressão de célula pequena (scripts/build_resumos_externos.mjs).
const EXTERNO = 'externo/';
const _privadosLogados = new Set(); // log de acesso: um evento por arquivo por sessão

/**
 * fetch de arquivo estatico. `/privado/<arquivo>` sai do bucket privado
 * datageo-privado (Supabase Storage, so usuario liberado); o resto e o
 * fetch normal do public/.
 */
export async function dgFetchData(url) {
  if (!url.startsWith(PRIVADO)) return fetch(url);
  const nome = url.slice(PRIVADO.length);
  // Usuário externo: o bucket nega tudo fora de externo/ (migrations 051 e 060); nem tenta.
  if (semPrivado() && !nome.startsWith(EXTERNO)) return new Response(null, { status: 403, statusText: 'Forbidden' });
  if (!_privadosLogados.has(nome) && registrar('dado_privado', nome)) _privadosLogados.add(nome);
  return fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/datageo-privado/${nome}`, {
    headers: await authHeaders(),
  });
}

/**
 * JSON de arquivo com duas versões: a completa no bucket privado e a
 * minimizada (LGPD) em public/. Usuário interno logado lê `privado`; externo
 * (semPrivado), sem sessão, ou qualquer falha no privado (HTTP, rede, JSON)
 * cai em `publico`. Por isso a camada que usa isto NÃO entra em
 * CAMADAS_PRIVADAS: o externo continua vendo a versão aberta.
 * @returns {Promise<{data: any, privado: boolean}>}
 */
export async function dgJsonPrivadoOuPublico(privado, publico, { sessao = temSessao } = {}) {
  if (!semPrivado() && await sessao().catch(() => false)) {
    try {
      const resp = await dgFetchData(privado);
      if (resp.ok) return { data: await resp.json(), privado: true };
    } catch {
      // cai no público
    }
  }
  const resp = await fetch(publico);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return { data: await resp.json(), privado: false };
}

/**
 * Resumo de base restrita para a ficha MUNICIPAL. Interno lê `privado` (o
 * arquivo completo); externo lê `/privado/externo/<externo>` (cópia
 * suprimida). Sem cruzar: falha do interno não cai na cópia do externo (ela
 * mostraria "0" onde é "<3"). Falha ou sem sessão: null.
 */
export async function dgJsonResumo(privado, externo) {
  try {
    const resp = await dgFetchData(semPrivado() ? `${PRIVADO}${EXTERNO}${externo}` : privado);
    return resp.ok ? await resp.json() : null;
  } catch {
    return null;
  }
}

/**
 * TTLs de cache client-side (sourceCache: TTL + dedup de voos concorrentes).
 * - Ficha municipal: reabrir o mesmo municipio e instantaneo.
 * - Chrome do HUD (ticker/briefing): janela curta, so para quem divide dado.
 * - Camadas: bem abaixo do menor updateInterval (5 min), so dedup de
 *   toggles/boot concorrentes; cada ciclo de poll continua buscando.
 */
export const DATAGEO_TTL = Object.freeze({
  ficha: 2 * 60_000,
  hud: 60_000,
  layer: 60_000,
});

/**
 * GET numa tabela/view via PostgREST. `query` e a query string PostgREST
 * (sem o '?'), ja montada pelo chamador. Paginacao via Range quando `range`
 * e passado como [from, to].
 *
 * Com `ttlMs > 0` a chamada passa pelo sourceCache, chaveada por
 * `table?query|range` (ou por `cacheKey`, obrigatorio na pratica quando a
 * query carrega um timestamp que muda a cada segundo). `staleOnError`
 * (default false) devolve o ultimo valor bom se o refetch falhar. Sem ttl,
 * comportamento original: `cache: 'no-store'`, um fetch por chamada.
 * O array devolvido pode ser compartilhado entre chamadores: nao mutar.
 * @returns {Promise<Array<Object>>} linhas (nunca null; erro lanca).
 */
export function dgSelect(table, query, {
  range = null,
  timeoutMs = 20_000,
  ttlMs = 0,
  cacheKey = null,
  staleOnError = false,
} = {}) {
  if (!(Number(ttlMs) > 0)) return dgSelectUncached(table, query, { range, timeoutMs });
  const key = cacheKey
    ? `dg:${cacheKey}`
    : `${table}?${query}|${range ? `${range[0]}-${range[1]}` : ''}`;
  return cachedSource(
    key,
    () => dgSelectUncached(table, query, { range, timeoutMs }),
    { ttlMs: Number(ttlMs), staleOnError },
  );
}

async function dgSelectUncached(table, query, { range, timeoutMs }) {
  const headers = await authHeaders();
  if (range) {
    headers['Range-Unit'] = 'items';
    headers['Range'] = `${range[0]}-${range[1]}`;
  }
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!resp.ok && resp.status !== 206) {
    throw new Error(`DataGeo ${table}: HTTP ${resp.status}`);
  }
  const rows = await resp.json();
  if (!Array.isArray(rows)) throw new Error(`DataGeo ${table}: resposta nao-array`);
  return rows;
}

/** Le o payload `data` de um cache_key do data_cache (null se ausente). */
export async function dgCache(cacheKey, options = {}) {
  const rows = await dgSelect(
    'data_cache',
    `select=data,fetched_at&cache_key=eq.${encodeURIComponent(cacheKey)}&limit=1`,
    options,
  );
  return rows.length > 0 ? rows[0] : null;
}

const isoZ = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

const FIRE_PAGE_SIZE = 1000;
const FIRE_MAX_ROWS = 20_000;
const FIRE_PAGE_CONCURRENCY = 4;

/**
 * Paginacao Range em paralelo, preservando a ordem. A primeira pagina vai
 * sozinha (a maioria das janelas cabe nela); se veio cheia, as seguintes
 * saem em ondas de `concurrency` requisicoes simultaneas. Para na primeira
 * pagina curta (as posteriores a ela sao descartadas, mesmo contrato do laco
 * sequencial) e nunca passa de `maxRows`. Qualquer pagina com erro rejeita.
 * @param {(from: number, to: number) => Promise<Array>} fetchPage
 * @returns {Promise<Array>}
 */
export async function fetchPagesParallel(fetchPage, {
  pageSize = FIRE_PAGE_SIZE,
  maxRows = FIRE_MAX_ROWS,
  concurrency = FIRE_PAGE_CONCURRENCY,
} = {}) {
  const rows = [];
  const first = await fetchPage(0, pageSize - 1);
  rows.push(...first);
  if (first.length < pageSize) return rows;

  const pool = createPool(concurrency);
  for (let waveStart = pageSize; waveStart < maxRows; waveStart += pageSize * concurrency) {
    const offsets = [];
    for (let k = 0; k < concurrency; k++) {
      const from = waveStart + k * pageSize;
      if (from >= maxRows) break;
      offsets.push(from);
    }
    const batches = await Promise.all(
      offsets.map((from) => pool.run(() => fetchPage(from, from + pageSize - 1))),
    );
    for (const batch of batches) {
      rows.push(...batch);
      if (batch.length < pageSize) return rows;
    }
  }
  return rows;
}

/**
 * Focos de calor das ultimas `windowHours` no shape que o firmsHeatmap
 * consome ({fetchedAt, stale, ttlMs, sources, count, fires}) — o mesmo
 * contrato do antigo proxy /api/firms, agora montado client-side a partir
 * de fire_spots. Janela default de 48 h: a fonte e o cron de 12 h do
 * DataGeo, e uma janela de 24 h estrita esvazia a camada logo apos cada
 * ciclo (a idade real de cada foco continua visivel no card).
 *
 * fire_spots nao persiste frp nem daynight — frp vai 0 (heat/tamanho
 * minimos) ate o ETL do c2 gravar o campo.
 */
export function fetchFiresPayload({ windowHours = 48 } = {}) {
  // Camada de focos, briefing heuristico e vigilancia pedem o mesmo payload
  // (ate 20 paginas): um voo compartilhado e 2 min de TTL, sem stale-on-error
  // para a falha continuar visivel na camada.
  return cachedSource(
    `fires:${windowHours}`,
    () => fetchFiresPayloadUncached(windowHours),
    { ttlMs: 2 * 60_000, staleOnError: false },
  );
}

async function fetchFiresPayloadUncached(windowHours) {
  const sinceDate = new Date(Date.now() - windowHours * 3600_000)
    .toISOString()
    .slice(0, 10);
  const select =
    'latitude,longitude,brightness,acq_date,acq_time,satellite,instrument,confidence,municipality';

  const query = `select=${select}&acq_date=gte.${sinceDate}&order=acq_date.desc,acq_time.desc`;
  const rows = await fetchPagesParallel(
    (from, to) => dgSelect('fire_spots', query, { range: [from, to] }),
    { pageSize: FIRE_PAGE_SIZE, maxRows: FIRE_MAX_ROWS, concurrency: FIRE_PAGE_CONCURRENCY },
  );

  const now = Date.now();
  const windowMs = windowHours * 3600_000;
  const forwardSlackMs = 2 * 3600_000;
  const fires = [];
  for (const row of rows) {
    const lat = Number(row.latitude);
    const lon = Number(row.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const hhmm = String(row.acq_time ?? '').trim().padStart(4, '0');
    const ms = /^\d{4}-\d{2}-\d{2}$/.test(row.acq_date ?? '') && /^\d{4}$/.test(hhmm)
      ? Date.parse(`${row.acq_date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00Z`)
      : NaN;
    if (!Number.isFinite(ms) || ms < now - windowMs || ms > now + forwardSlackMs) continue;
    fires.push({
      lat,
      lon,
      frp: 0,
      confidence: typeof row.confidence === 'string' ? row.confidence : '',
      brightness: Number.isFinite(Number(row.brightness)) ? Number(row.brightness) : 0,
      brightnessTi5: 0,
      daynight: '',
      acqDate: row.acq_date,
      acqTime: String(row.acq_time ?? ''),
      satellite: typeof row.satellite === 'string' ? row.satellite : '',
      instrument: typeof row.instrument === 'string' ? row.instrument : 'VIIRS',
      municipality: typeof row.municipality === 'string' ? row.municipality : '',
    });
  }

  return {
    fetchedAt: now,
    stale: false,
    ttlMs: 10 * 60_000,
    sources: [{ source: 'DATAGEO_PR_SUPABASE', count: fires.length, ok: true }],
    count: fires.length,
    fires,
  };
}

/** Ultima leitura por estacao do INMET/Open-Meteo (janela de 24 h). */
export async function fetchClimateStations() {
  const since = isoZ(new Date(Date.now() - 24 * 3600_000));
  const rows = await dgSelect(
    'climate_data',
    'select=station_code,station_name,municipality,ibge_code,latitude,longitude,' +
      'temperature,humidity,precipitation,wind_speed,wind_direction,pressure,observed_at' +
      `&observed_at=gte.${since}&order=observed_at.desc&limit=2000`,
    { ttlMs: DATAGEO_TTL.layer, cacheKey: 'layer:climate' },
  );
  const byStation = new Map();
  for (const row of rows) {
    const code = row.station_code ?? '';
    if (!code || byStation.has(code)) continue;
    if (!Number.isFinite(Number(row.latitude)) || !Number.isFinite(Number(row.longitude))) continue;
    byStation.set(code, row);
  }
  return [...byStation.values()];
}

/** Estacoes fluviometricas (linha mais recente por estacao). */
export async function fetchRiverStations() {
  const rows = await dgSelect(
    'river_levels',
    'select=station_code,station_name,river_name,municipality,latitude,longitude,' +
      'level_cm,flow_m3s,alert_level,observed_at&order=observed_at.desc&limit=200',
    { ttlMs: DATAGEO_TTL.layer },
  );
  const byStation = new Map();
  for (const row of rows) {
    const code = row.station_code ?? '';
    if (!code || byStation.has(code)) continue;
    byStation.set(code, row);
  }
  return [...byStation.values()];
}

/** Alertas CEMADEN ativos (ultimos 3 dias, nao expirados). */
export async function fetchCemadenAlerts() {
  const cutoff = isoZ(new Date(Date.now() - 3 * 86_400_000));
  const nowIso = isoZ(new Date());
  return dgSelect(
    'cemaden_alerts',
    'select=alert_code,alert_type,severity,municipality,ibge_code,description,' +
      `issued_at,expires_at&issued_at=gte.${cutoff}` +
      `&or=(expires_at.is.null,expires_at.gt.${nowIso})&order=issued_at.desc&limit=500`,
    { ttlMs: DATAGEO_TTL.layer, cacheKey: 'layer:cemaden' },
  );
}

/**
 * IRTC dos 399 municipios. `select=*` traz os has_* por dominio (migration 054
 * do c2-parana, IRTC v1.1) quando existem, sem quebrar contra o banco antigo.
 */
export async function fetchIrtcScores() {
  return dgSelect(
    'irtc_scores',
    'select=*&order=irtc_score.desc&limit=500',
    { ttlMs: DATAGEO_TTL.layer },
  );
}

/** Qualidade do ar AQICN nas cidades monitoradas (linha mais recente por cidade). */
export async function fetchAirQuality() {
  const rows = await dgSelect(
    'air_quality',
    'select=city,station_name,aqi,dominant_pollutant,pm25,pm10,o3,no2,so2,co,observed_at' +
      '&order=observed_at.desc&limit=200',
    { ttlMs: DATAGEO_TTL.layer },
  );
  const byCity = new Map();
  for (const row of rows) {
    const city = row.city ?? '';
    if (!city || byCity.has(city)) continue;
    byCity.set(city, row);
  }
  return [...byCity.values()];
}

/** Anomalias estatisticas (z-score) dos ultimos 7 dias. */
export async function fetchAnomalies() {
  const cutoff = isoZ(new Date(Date.now() - 7 * 86_400_000));
  return dgSelect(
    'anomalies',
    'select=domain,indicator,station_code,municipality,observed_value,z_score,' +
      'window_mean,window_stddev,window_size,' +
      `detected_at&detected_at=gte.${cutoff}&order=detected_at.desc&limit=200`,
    { ttlMs: DATAGEO_TTL.layer, cacheKey: 'layer:anomalies' },
  );
}

/** Incidentes OODA ativos (nao resolvidos/fechados). */
export async function fetchActiveIncidents() {
  return dgSelect(
    'incidents',
    'select=id,title,type,severity,status,detected_at,affected_municipalities,' +
      'description,ooda_phase,updated_at' +
      '&status=not.in.(resolved,closed)&order=detected_at.desc&limit=200',
    { ttlMs: DATAGEO_TTL.layer },
  );
}

/** Estacoes de telemetria InfoHidro/SIMEPAR (cache do scrape-infohidro). */
export async function fetchInfohidroStations() {
  const cached = await dgCache('infohidro_estacoes_pr', { ttlMs: DATAGEO_TTL.layer });
  const payload = cached?.data;
  const items = Array.isArray(payload) ? payload : (payload?.items ?? []);
  const publicas = Array.isArray(items) ? items : [];
  return [...publicas, ...(await fetchInfohidroSanepar())];
}

/**
 * Estações Sanepar/IAT com parâmetros dos reservatórios (acesso restrito,
 * bucket privado, gravado pelo scrape-infohidro). Sem sessão ou sem acesso:
 * [] e a camada mostra só as públicas.
 */
async function fetchInfohidroSanepar() {
  try {
    const resp = await dgFetchData('/privado/infohidro-sanepar.json');
    if (!resp.ok) return [];
    const items = (await resp.json())?.items;
    return Array.isArray(items) ? items.map((s) => ({ ...s, restrito: true })) : [];
  } catch {
    return [];
  }
}

/** Ultimas noticias do PR (ticker). */
export async function fetchNews(limit = 30) {
  return dgSelect(
    'news_items',
    `select=title,source,url,urgency,published_at&order=published_at.desc&limit=${limit}`,
    { ttlMs: DATAGEO_TTL.hud },
  );
}

/** Relatorio situacional mais recente. */
export async function fetchLatestSituationalReport() {
  const rows = await dgSelect(
    'situational_reports',
    'select=report_date,executive_summary,recommendations,active_alerts_count,' +
      'top_risks,generated_at&order=report_date.desc&limit=1',
    { ttlMs: DATAGEO_TTL.hud },
  );
  return rows.length > 0 ? rows[0] : null;
}

/** Recorte e resolucao da grade meteorologica compartilhada (vento + chuva). */
export const WEATHER_GRID_BOUNDS = Object.freeze({
  west: -55.0, south: -27.0, east: -48.0, north: -22.3,
});
export const WEATHER_GRID_WIDTH = 22;
export const WEATHER_GRID_HEIGHT = 15;
/**
 * Janela do cache da grade. Menor que o updateInterval de 30 min das duas
 * camadas que a consomem, entao cada ciclo de poll busca exatamente uma vez —
 * e, no mesmo ciclo, a segunda camada reaproveita o resultado da primeira em
 * vez de dobrar o trafego contra a Open-Meteo.
 */
const WEATHER_GRID_TTL_MS = 25 * 60_000;

let _weatherGridCache = null; // { at, promise }

/**
 * Grade de vento a 10 m + precipitacao sobre o PR (Open-Meteo, gratuito e sem
 * chave). Vento sai no formato do cesium-wind-layer: componentes u/v em
 * Float32Array row-major, linha 0 = SUL (flipY false, convencao default da
 * lib); `precip` acompanha a MESMA indexacao.
 *
 * Grade 22x15 (~0,33 graus, ~33 km) e suficiente para o efeito nullschool
 * estadual. As duas variaveis viajam na MESMA requisicao — a lista `current=`
 * da Open-Meteo aceita as tres de uma vez —, entao a chuva nao custa nenhum
 * round-trip a mais que o vento ja pagava.
 *
 * A PROMESSA e memoizada (nao o valor), o que resolve de uma vez o cache por
 * tempo e a deduplicacao de chamadas concorrentes: as duas camadas subindo
 * juntas no boot compartilham um unico voo. Falha nunca e cacheada.
 * @returns {Promise<{u: {array: Float32Array}, v: {array: Float32Array}, precip: Float32Array, width: number, height: number, bounds: object}>}
 */
export function fetchWeatherGrid() {
  const now = Date.now();
  if (_weatherGridCache && now - _weatherGridCache.at < WEATHER_GRID_TTL_MS) {
    return _weatherGridCache.promise;
  }
  const promise = fetchWeatherGridPersisted(now).catch((err) => {
    _weatherGridCache = null;
    throw err;
  });
  _weatherGridCache = { at: now, promise };
  return promise;
}

/** Zera a memoizacao em memoria da grade (testes e troca de sessao). */
export function resetWeatherGridMemo() {
  _weatherGridCache = null;
}

const WEATHER_GRID_EXPECTED = {
  width: WEATHER_GRID_WIDTH,
  height: WEATHER_GRID_HEIGHT,
  bounds: WEATHER_GRID_BOUNDS,
};
const WEATHER_RETRY_DELAY_MS = 20_000;
const SERVER_WEATHER_GRID_KEY = 'meteo_grade_pr';

function browserStorage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Grade com persistencia (weatherGridStore): copia fresca no localStorage nao
 * gasta cota da Open-Meteo; falha da API (429/503/timeout) devolve a ultima
 * grade boa de ate 6 h, marcada `stale`. Uma nova tentativa em 429/503 quando
 * nao ha copia nenhuma. O resultado sempre traz `fetchedAt` (hora do dado).
 */
async function fetchWeatherGridPersisted(now) {
  const storage = browserStorage();
  const stored = readStoredGrid(storage, WEATHER_GRID_EXPECTED);
  const state = classifyStoredGrid(stored?.fetchedAt, now, WEATHER_GRID_TTL_MS);
  if (state === 'fresh') return { ...stored.grid, fetchedAt: stored.fetchedAt, stale: false };

  // Caminho normal: a grade que o job etl-meteo-grade (pg_cron, 30 min) grava
  // no data_cache. Uma leitura pequena no Supabase, nenhuma chamada da cota da
  // Open-Meteo por visitante.
  const server = await fetchServerWeatherGrid(now);
  if (server) {
    writeStoredGrid(storage, server.grid, server.fetchedAt);
    return { ...server.grid, fetchedAt: server.fetchedAt, stale: false };
  }

  const fallback = state === 'stale' ? stored : null;
  try {
    const grid = await fetchWeatherGridWithRetry({ retry: !fallback });
    const fetchedAt = Date.now();
    writeStoredGrid(storage, grid, fetchedAt);
    return { ...grid, fetchedAt, stale: false };
  } catch (err) {
    if (fallback) {
      console.warn('[DataGeo:open-meteo] usando grade salva após falha:', err?.message || err);
      return { ...fallback.grid, fetchedAt: fallback.fetchedAt, stale: true };
    }
    throw err;
  }
}

/** Grade do data_cache, ou null se ausente, invalida, velha ou com erro. */
async function fetchServerWeatherGrid(now) {
  try {
    const row = await dgCache(SERVER_WEATHER_GRID_KEY);
    const parsed = parseServerGrid(row?.data, WEATHER_GRID_EXPECTED);
    if (!parsed || now - parsed.fetchedAt > SERVER_GRID_MAX_AGE_MS) return null;
    return parsed;
  } catch (err) {
    console.warn('[DataGeo:open-meteo] grade do servidor indisponível:', err?.message || err);
    return null;
  }
}

async function fetchWeatherGridWithRetry({ retry }) {
  try {
    return await fetchWeatherGridUncached();
  } catch (err) {
    if (!retry || !isRetryableWeatherStatus(err?.status)) throw err;
    await new Promise((resolve) => setTimeout(resolve, WEATHER_RETRY_DELAY_MS));
    return fetchWeatherGridUncached();
  }
}

async function fetchWeatherGridUncached() {
  const bounds = { ...WEATHER_GRID_BOUNDS };
  const width = WEATHER_GRID_WIDTH;
  const height = WEATHER_GRID_HEIGHT;
  const lats = [];
  const lons = [];
  for (let j = 0; j < height; j++) {
    const lat = bounds.south + ((bounds.north - bounds.south) * j) / (height - 1);
    for (let i = 0; i < width; i++) {
      const lon = bounds.west + ((bounds.east - bounds.west) * i) / (width - 1);
      lats.push(lat.toFixed(3));
      lons.push(lon.toFixed(3));
    }
  }

  const u = new Float32Array(width * height);
  const v = new Float32Array(width * height);
  // Precipitacao acumulada na hora anterior, em mm (Open-Meteo `precipitation`).
  const precip = new Float32Array(width * height);
  const chunk = 110;
  for (let start = 0; start < lats.length; start += chunk) {
    const la = lats.slice(start, start + chunk).join(',');
    const lo = lons.slice(start, start + chunk).join(',');
    const resp = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
        '&current=wind_speed_10m,wind_direction_10m,precipitation&wind_speed_unit=ms',
      { signal: AbortSignal.timeout(20_000) },
    );
    if (!resp.ok) {
      const error = new Error(
        resp.status === 429
          ? 'Open-Meteo HTTP 429 (limite de chamadas por IP)'
          : `Open-Meteo HTTP ${resp.status}`,
      );
      error.status = resp.status;
      throw error;
    }
    const data = await resp.json();
    const points = Array.isArray(data) ? data : [data];
    points.forEach((pt, k) => {
      const idx = start + k;
      const speed = Number(pt?.current?.wind_speed_10m ?? 0);
      const dir = (Number(pt?.current?.wind_direction_10m ?? 0) * Math.PI) / 180;
      // Direcao meteorologica = de onde o vento VEM.
      u[idx] = -speed * Math.sin(dir);
      v[idx] = -speed * Math.cos(dir);
      const mm = Number(pt?.current?.precipitation);
      precip[idx] = Number.isFinite(mm) && mm > 0 ? mm : 0;
    });
  }

  return { u: { array: u }, v: { array: v }, precip, width, height, bounds };
}

/**
 * Nome historico da grade, mantido porque a camada de ventos fala por ele.
 * @returns {Promise<object>}
 */
export function fetchWindGrid() {
  return fetchWeatherGrid();
}

/**
 * Line-up da APPA (payload do job etl-lineup-appa em data_cache). Devolve o
 * payload bruto; validacao de versao/idade em portLineup.validLineup.
 */
export async function fetchPortLineup() {
  const row = await dgCache('appa_lineup_pr', { ttlMs: DATAGEO_TTL.layer });
  return row?.data ?? null;
}

/** Embarcacoes AIS das ultimas 24 h (posicao mais recente por MMSI). */
export async function fetchVessels() {
  const since = isoZ(new Date(Date.now() - 24 * 3600_000));
  const rows = await dgSelect(
    'maritime_traffic',
    'select=mmsi,vessel_name,ship_type_label,latitude,longitude,sog_knots,' +
      'imo,callsign,length_m,width_m,draught_m,heading_deg,eta,' +
      `cog_deg,nav_status_label,destination,observed_at&observed_at=gte.${since}` +
      '&order=observed_at.desc&limit=2000',
    { ttlMs: DATAGEO_TTL.layer, cacheKey: 'layer:vessels' },
  );
  const byMmsi = new Map();
  for (const row of rows) {
    const mmsi = row.mmsi;
    if (mmsi === null || mmsi === undefined || byMmsi.has(mmsi)) continue;
    byMmsi.set(mmsi, row);
  }
  return [...byMmsi.values()];
}

/**
 * Trafego aereo para a camada de voos em PRODUCAO (deploy estatico, sem o
 * proxy OpenSky do dev-server). Edge Function aviacao-live do c2: le o
 * adsb.lol na hora e devolve JA NO SHAPE /states/all do OpenSky, o contrato
 * que o flights.js do GEV inteiro fala. Desde 2026-10-28 nada passa pelo
 * banco (a tabela aviation_traffic estourava o disk IO do Supabase).
 */
export async function fetchAviationStates() {
  const resp = await fetch(`${SUPABASE_URL}/functions/v1/aviacao-live`, {
    headers: await authHeaders(),
    cache: 'no-store',
  });
  if (!resp.ok) throw new Error(`aviacao-live HTTP ${resp.status}`);
  return resp.json();
}

// --------------------------------------------------------------------------
// Ficha municipal (clique no poligono) — agrega tudo que o ecossistema tem
// por municipio. Cada chave e uma SECAO da ficha; novas bases = novas
// chaves aqui + um builder em datageoFicha.js. Promise.allSettled: uma
// fonte fora do ar nao derruba a ficha.
// --------------------------------------------------------------------------

const AQICN_IBGE_TO_CITY = {
  4106902: 'curitiba', 4113700: 'londrina', 4115200: 'maringa',
  4108304: 'foz', 4104808: 'cascavel', 4119905: 'ponta-grossa',
  4125506: 'sao-jose-dos-pinhais', 4109401: 'guarapuava',
  4128104: 'umuarama', 4127700: 'toledo', 4118204: 'paranagua',
  4101408: 'apucarana',
};

const stripAccents = (t) =>
  String(t ?? '').toLowerCase().trim().normalize('NFD').replace(/\p{Mn}/gu, '');

export async function fetchMunicipioFicha(ibge, nome) {
  const code = String(ibge);
  const iso7 = isoZ(new Date(Date.now() - 7 * 86_400_000));
  const d30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const nowIso = isoZ(new Date());

  // Cache de 2 min por secao: reabrir a ficha e instantaneo; stale-on-error
  // porque uma secao antiga e melhor que uma secao em erro.
  const fichaOpts = (cacheKey = null) => ({
    ttlMs: DATAGEO_TTL.ficha,
    staleOnError: true,
    ...(cacheKey ? { cacheKey } : {}),
  });

  const tasks = {
    irtc: dgSelect(
      'irtc_scores',
      // * inclui os has_* do IRTC v1.1 quando o banco ja os tem
      `select=*&ibge_code=eq.${code}&limit=1`,
      fichaOpts(),
    ),
    dengueSerie: dgSelect(
      'dengue_data',
      'select=year,epidemiological_week,cases,cases_est,alert_level,incidence_rate' +
        `&ibge_code=eq.${code}&order=year.desc,epidemiological_week.desc&limit=8`,
      fichaOpts(),
    ),
    dengueProj: dgSelect(
      'dengue_projections',
      'select=projected_week,projected_year,projected_cases,trend,r_squared' +
        `&ibge_code=eq.${code}&order=projected_year.asc,projected_week.asc&limit=4`,
      fichaOpts(),
    ),
    focos: dgSelect(
      'fire_spots',
      `select=acq_date&municipality=eq.${encodeURIComponent(nome)}&acq_date=gte.${d30}&limit=1000`,
      fichaOpts(),
    ),
    clima: dgSelect(
      'climate_data',
      'select=station_name,temperature,humidity,precipitation,wind_speed,observed_at' +
        `&ibge_code=eq.${code}&order=observed_at.desc&limit=1`,
      fichaOpts(),
    ),
    rios: dgSelect(
      'river_levels',
      'select=station_name,river_name,level_cm,alert_level,observed_at' +
        `&municipality=eq.${encodeURIComponent(nome)}&order=observed_at.desc&limit=5`,
      fichaOpts(),
    ),
    cemaden: dgSelect(
      'cemaden_alerts',
      `select=alert_type,severity,issued_at,expires_at&ibge_code=eq.${code}` +
        `&issued_at=gte.${isoZ(new Date(Date.now() - 3 * 86_400_000))}` +
        `&or=(expires_at.is.null,expires_at.gt.${nowIso})&order=issued_at.desc&limit=5`,
      fichaOpts(`ficha:cemaden:${code}`),
    ),
    anomalias: dgSelect(
      'anomalies',
      'select=indicator,z_score,observed_value,municipality,detected_at' +
        `&detected_at=gte.${iso7}&order=detected_at.desc&limit=200`,
      fichaOpts('ficha:anomalias'),
    ),
    ar: AQICN_IBGE_TO_CITY[code]
      ? dgSelect(
          'air_quality',
          'select=aqi,dominant_pollutant,pm25,observed_at' +
            `&city=eq.${AQICN_IBGE_TO_CITY[code]}&order=observed_at.desc&limit=1`,
          fichaOpts(),
        )
      : Promise.resolve([]),
    incidentes: dgSelect(
      'incidents',
      'select=title,type,severity,status,detected_at' +
        `&affected_municipalities=cs.${encodeURIComponent(
          JSON.stringify([{ ibge_code: code }]),
        )}&status=not.in.(resolved,closed)&order=detected_at.desc&limit=5`,
      fichaOpts(),
    ),
    noticias: dgSelect(
      'news_items',
      `select=title,source,url,urgency,published_at&title=ilike.${encodeURIComponent(
        `*${nome}*`,
      )}&order=published_at.desc&limit=3`,
      fichaOpts(),
    ),
  };

  const keys = Object.keys(tasks);
  const settled = await Promise.allSettled(Object.values(tasks));
  const out = {};
  keys.forEach((key, i) => {
    const r = settled[i];
    out[key] = r.status === 'fulfilled' ? r.value : { error: r.reason?.message };
  });

  // Anomalias: a tabela grava municipio sem padrao de acento (fonte INMET);
  // o filtro por nome normalizado acontece aqui, client-side.
  if (Array.isArray(out.anomalias)) {
    const alvo = stripAccents(nome);
    out.anomalias = out.anomalias
      .filter((a) => stripAccents(a.municipality) === alvo)
      .slice(0, 5);
  }
  // Focos: contagens 7d/30d a partir das datas.
  if (Array.isArray(out.focos)) {
    const corte7 = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    out.focos = {
      d30: out.focos.length,
      d7: out.focos.filter((f) => (f.acq_date ?? '') >= corte7).length,
    };
  }
  return out;
}

/** Dengue: ultima semana epidemiologica disponivel, por municipio. */
export async function fetchDengueLatestWeek() {
  const latest = await dgSelect(
    'dengue_data',
    'select=year,epidemiological_week&order=year.desc,epidemiological_week.desc&limit=1',
    { ttlMs: DATAGEO_TTL.layer },
  );
  if (latest.length === 0) return { year: null, week: null, rows: [] };
  const { year, epidemiological_week: week } = latest[0];
  const rows = await dgSelect(
    'dengue_data',
    'select=ibge_code,municipality_name,cases,cases_est,alert_level,incidence_rate,' +
      'population,fetched_at' +
      `&year=eq.${year}&epidemiological_week=eq.${week}&limit=500`,
    { ttlMs: DATAGEO_TTL.layer },
  );
  return { year, week, rows };
}
