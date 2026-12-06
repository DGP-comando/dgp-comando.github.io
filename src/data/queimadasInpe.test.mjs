import assert from 'node:assert/strict';
import test from 'node:test';
import { camadasDoPeriodo, nomeProprio, normalizarFoco, resumirFocos, wfsUrl } from './queimadasInpe.js';

const AGORA = Date.parse('2026-12-06T12:00:00Z');
const H = 3_600_000;

const feicao = (props, lon = -51.58, lat = -24.12) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: {
    foco_id: 'x', data_hora_gmt: '2026-12-04T17:49:00Z', satelite: 'NOAA-21',
    municipio: 'LIDIANÓPOLIS', id_2: 4113429, frp: 0.5, risco_fogo: -999,
    numero_dias_sem_chuva: 0, precipitacao: 6.59, bioma: 'Mata Atlântica', ...props,
  },
});

test('normaliza: acento preservado, sentinela -999 e null viram ausente, zero é valor', () => {
  const f = normalizarFoco(feicao({ frp: null }));
  assert.equal(f.municipio, 'Lidianópolis');
  assert.equal(f.ibge, '4113429');
  assert.equal(f.risco, null);
  assert.equal(f.frp, null);
  assert.equal(f.diasSemChuva, 0);
  assert.equal(f.bioma, 'Mata Atlântica');
  assert.equal(f.ms, Date.parse('2026-12-04T17:49:00Z'));
  assert.equal(normalizarFoco({ properties: {}, geometry: null }), null);
});

test('nome próprio pt-BR', () => {
  assert.equal(nomeProprio('SÃO JOSÉ DOS PINHAIS'), 'São José dos Pinhais');
  assert.equal(nomeProprio('PONTAL DO PARANÁ'), 'Pontal do Paraná');
});

test('camadas: ano corrente, e o anterior só quando a janela cruza a virada', () => {
  assert.deepEqual(camadasDoPeriodo('satref', AGORA - 30 * 24 * H, AGORA), ['dados_abertos:focos_ano_atual_br_satref']);
  const jan = Date.parse('2027-01-10T00:00:00Z');
  assert.deepEqual(camadasDoPeriodo('todosats', jan - 30 * 24 * H, jan), [
    'dados_abertos:focos_ano_atual_br_todosats',
    'dados_abertos:focos_2026_br_todosats',
  ]);
});

test('URL do WFS leva o CQL codificado', () => {
  const u = new URL(wfsUrl('dados_abertos:focos_ano_atual_br_satref', "id_1=41 AND data_hora_gmt>='2026-11-06T00:00:00Z'"));
  assert.equal(u.searchParams.get('CQL_FILTER'), "id_1=41 AND data_hora_gmt>='2026-11-06T00:00:00Z'");
  assert.equal(u.searchParams.get('outputFormat'), 'application/json');
});

const foco = (ibge, horasAtras, extra = {}) => ({
  id: `${ibge}-${horasAtras}`, ibge: String(ibge), ms: AGORA - horasAtras * H, municipio: `M${ibge}`,
  satelite: 'NOAA-20', frp: null, risco: null, diasSemChuva: null, ...extra,
});

test('resumo municipal: janelas 48 h / 7 d / 30 d, máximos e último foco', () => {
  const todos = { truncado: false, focos: [foco(1, 10, { frp: 12, risco: 0.8, diasSemChuva: 9 }), foco(1, 60), foco(1, 200, { frp: 40 }), foco(2, 5)] };
  const ref = { focos: [{ ...foco(1, 100), satelite: 'AQUA_M-T' }, { ...foco(2, 3), satelite: 'AQUA_M-T' }] };
  const r = resumirFocos({ ref, todos }, ['1'], AGORA);
  assert.deepEqual(r.ref, { d7: 1, d30: 1, satelite: 'AQUA_M-T', incompleto: false });
  assert.equal(r.todos.h48, 1);
  assert.equal(r.todos.d7, 2);
  assert.equal(r.todos.d30, 3);
  assert.equal(r.todos.frpMax, 40);
  assert.equal(r.todos.riscoMax, 0.8);
  assert.equal(r.todos.diasSemChuvaMax, 9);
  assert.equal(r.todos.ultimo.municipio, 'M1');
  assert.deepEqual(r.municipios, []);
});

test('resumo regional: soma os municípios e lista os 3 com mais focos', () => {
  const todos = { truncado: true, focos: [foco(1, 1), foco(2, 2), foco(2, 3), foco(3, 4), foco(4, 5), foco(4, 6), foco(4, 7), foco(9, 1)] };
  const r = resumirFocos({ ref: null, todos }, [1, 2, 3, 4], AGORA);
  assert.equal(r.ref, null);
  assert.equal(r.todos.d30, 7);
  assert.equal(r.todos.incompleto, true);
  assert.deepEqual(r.municipios.map((m) => [m.ibge, m.n]), [['4', 3], ['2', 2], ['1', 1]]);
});

test('sem fonte nenhuma: null; recorte sem focos: zeros', () => {
  assert.equal(resumirFocos({ ref: null, todos: null }, ['1'], AGORA), null);
  const r = resumirFocos({ ref: { focos: [], parcial: true }, todos: { focos: [], truncado: false } }, ['1'], AGORA);
  assert.equal(r.ref.incompleto, true);
  assert.equal(r.ref.d30, 0);
  assert.equal(r.todos.d30, 0);
  assert.equal(r.todos.ultimo, null);
  assert.equal(r.todos.frpMax, null);
});
