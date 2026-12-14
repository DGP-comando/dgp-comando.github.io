import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMADAS_PRIVADAS, definirExterno, ehExterno } from './acessoExterno.js';
import { dgFetchData, dgJsonPrivadoOuPublico, dgJsonResumo } from './datageoClient.js';
import { LAYERS } from '../maplibre/layers/index.js';

test('toda camada privada da lista existe no registro de camadas', () => {
  const ids = new Set(LAYERS.map((l) => l.id));
  assert.deepEqual([...CAMADAS_PRIVADAS].filter((id) => !ids.has(id)), []);
});

test('ehExterno só com a flag booleana do app_metadata', () => {
  assert.equal(ehExterno({ app_metadata: { datageo: true, datageo_externo: true } }), true);
  assert.equal(ehExterno({ app_metadata: { datageo: true, datageo_externo: 'true' } }), false);
  assert.equal(ehExterno({ user_metadata: { datageo_externo: true } }), false); // editável pelo usuário
  assert.equal(ehExterno(null), false);
});

test('externo: /privado/ vira 403 sem requisição; arquivo aberto segue normal', async () => {
  const chamadas = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { chamadas.push(String(url)); return new Response('{}'); };
  try {
    definirExterno(true);
    const r = await dgFetchData('/privado/caf-pontos.json');
    assert.equal(r.status, 403);
    assert.equal(chamadas.length, 0);
    await dgFetchData('/data/municipios.json');
    assert.deepEqual(chamadas, ['/data/municipios.json']);
  } finally {
    definirExterno(false);
    globalThis.fetch = real;
  }
});

test('dgJsonPrivadoOuPublico: interno lê o privado; externo, sem sessão ou falha cai no público', async () => {
  const real = globalThis.fetch;
  let chamadas = [];
  let privadoResp = () => new Response('{"v":"priv"}');
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return String(url).includes('datageo-privado') ? privadoResp() : new Response('{"v":"pub"}');
  };
  const ler = (sessao) => dgJsonPrivadoOuPublico('/privado/a.geojson', '/data/a.geojson', { sessao: async () => sessao });
  try {
    assert.deepEqual(await ler(true), { data: { v: 'priv' }, privado: true });

    chamadas = [];
    assert.deepEqual(await ler(false), { data: { v: 'pub' }, privado: false });
    assert.deepEqual(chamadas, ['/data/a.geojson']); // sem sessão: nem tenta o bucket

    chamadas = [];
    definirExterno(true);
    assert.deepEqual(await ler(true), { data: { v: 'pub' }, privado: false });
    assert.deepEqual(chamadas, ['/data/a.geojson']);
    definirExterno(false);

    for (const falha of [() => new Response(null, { status: 400 }), () => new Response('não é json'), () => { throw new Error('rede'); }]) {
      privadoResp = falha;
      assert.deepEqual(await ler(true), { data: { v: 'pub' }, privado: false });
    }
  } finally {
    definirExterno(false);
    globalThis.fetch = real;
  }
});

test('externo: só /privado/externo/ passa; o resto do bucket segue 403 sem requisição', async () => {
  const chamadas = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { chamadas.push(String(url)); return new Response('{}'); };
  try {
    definirExterno(true);
    assert.equal((await dgFetchData('/privado/caf-municipios.json')).status, 403);
    assert.equal((await dgFetchData('/privado/externoX/a.json')).status, 403);
    assert.equal(chamadas.length, 0);
    await dgFetchData('/privado/externo/caf-municipios.json');
    assert.equal(chamadas.length, 1);
    assert.match(chamadas[0], /datageo-privado\/externo\/caf-municipios\.json$/);
  } finally {
    definirExterno(false);
    globalThis.fetch = real;
  }
});

test('dgJsonResumo: interno lê o completo; externo, a cópia; falha não cruza', async () => {
  const real = globalThis.fetch;
  const chamadas = [];
  let ok = true;
  globalThis.fetch = async (url) => { chamadas.push(String(url)); return ok ? new Response('{"v":1}') : new Response(null, { status: 500 }); };
  try {
    assert.deepEqual(await dgJsonResumo('/privado/x.json', 'x-ext.json'), { v: 1 });
    assert.match(chamadas.at(-1), /datageo-privado\/x\.json$/);
    definirExterno(true);
    assert.deepEqual(await dgJsonResumo('/privado/x.json', 'x-ext.json'), { v: 1 });
    assert.match(chamadas.at(-1), /datageo-privado\/externo\/x-ext\.json$/);
    definirExterno(false);
    ok = false;
    const n = chamadas.length;
    assert.equal(await dgJsonResumo('/privado/x.json', 'x-ext.json'), null);
    assert.equal(chamadas.length, n + 1); // interno com falha: null, sem cair na cópia do externo
  } finally {
    definirExterno(false);
    globalThis.fetch = real;
  }
});

test('externo: regional soma a cópia municipal como piso, sem ler nada fora de externo/', async () => {
  const real = globalThis.fetch;
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    return new Response(JSON.stringify({ municipios: { 1: { agro_sif: 7, agro_idr: null, km_total: 10, km_rural: 5, km_conv: 1,
      associacoes: [], regional: 'R', adesao: 'municipal', estabelecimentos: null, a: [5, null], projetos: { Leite: 3, Café: null } },
      2: { agro_sif: 4, agro_idr: null, km_total: 1, km_rural: 1, km_conv: 0, associacoes: [], regional: 'R' } },
    grupos: [], atividades: ['x', 'y'], associacoes: {} }));
  };
  try {
    definirExterno(true);
    const [{ getIndicadores }, { getSusaf }, { getExploracoesMunicipios }, { getUrsGetec }, { getCaf }] = await Promise.all([
      import('./indicadoresMunicipais.js'), import('./susaf.js'), import('../maplibre/layers/defesaAgropecuaria.js'),
      import('./programasIdr.js'), import('./cafFamilias.js')]);
    const ind = await getIndicadores([1]);
    assert.deepEqual([ind.agro_sif, ind.agro_idr, 'agro_total' in ind], [7, null, false]);
    const reg = await getIndicadores([1, 2]);
    assert.deepEqual([reg.agro_sif, reg.agro_idr, reg.agro_idr_parcial, 'agro_total' in reg], [11, 2, true, false]);
    assert.equal(reg.km_total, 11);
    assert.equal((await getSusaf([1])).estabelecimentos, null);
    const sus = await getSusaf([1, 2]);
    assert.deepEqual([sus.n, sus.aderiram, sus.estabelecimentos], [2, 1, null]);
    const adp = await getExploracoesMunicipios([1]);
    assert.deepEqual([adp.a, adp.total, adp.parcial], [[5, null], 6, true]);
    const adpR = await getExploracoesMunicipios([1, 2]);
    assert.deepEqual([adpR.total, adpR.parcial], [6, true]);
    assert.deepEqual(await getUrsGetec([1]), { total: 4, projetos: [['Leite', 3]], parcial: true });
    assert.deepEqual(await getUrsGetec([1, 2]), { total: 4, projetos: [['Leite', 3]], parcial: true });
    assert.equal((await getCaf([1, 2])).agregadoExterno, true);
    assert.deepEqual(chamadas.filter((u) => !/datageo-privado\/externo\//.test(u)), []);
  } finally {
    definirExterno(false);
    globalThis.fetch = real;
  }
});

test('CAF PJ na ficha: tipo suprimido fica null; total marca parcial', async () => {
  const { resumoPj } = await import('./cafFamilias.js');
  const pj = { tipos: ['A', 'B'], municipios: { 1: { pj: { A: null, B: 4 }, associadas: null } } };
  assert.deepEqual(resumoPj(pj, [1]), { tipos: { A: null, B: 4 }, total: 5, parcial: true, associadas: null });
});
