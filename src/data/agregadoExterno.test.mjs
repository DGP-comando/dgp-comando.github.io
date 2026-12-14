import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cafAgregadoExterno, piso, susafAgregadoExterno } from './agregadoExterno.js';

test('piso: visível soma, suprimida conta 1, desconhecido só marca parcial', () => {
  assert.deepEqual(piso([5, null, 3]), { v: 9, parcial: true });
  assert.deepEqual(piso([5, 3]), { v: 8, parcial: false });
  assert.deepEqual(piso([null]), { v: null, parcial: false }); // uma célula sozinha segue "<3"
  assert.deepEqual(piso([null, null]), { v: 2, parcial: true });
  assert.deepEqual(piso([4, undefined]), { v: 4, parcial: true });
  assert.deepEqual(piso([0, undefined]), { v: 0, parcial: true });
});

const copia = {
  referencia: '2026-11-30', anterior: '2024-07-23', vence_dias: 180,
  municipios: {
    1: { caf: { '2025-10': 40 }, dap: { '2025-10': 0 }, vencer: 5, vencidas: 0, produtos: [{ p: 'Soja', n: 10 }],
      pronaf: { A: null, B: 10, V: 28 }, publico: { assentados: 0 }, mo: { familiar: 90, com_contratada: 3, contratada: 7 },
      mulheres: 8, idr: null, quase: ['idr'] },
    2: { caf: { '2025-10': 12 }, dap: { '2025-10': 0 }, vencer: null, vencidas: null, produtos: [{ p: 'Soja', n: null }, { p: 'Milho', n: 4 }],
      pronaf: null, publico: { assentados: null }, mo: { familiar: 30, com_contratada: 0, contratada: null }, mulheres: null, idr: 9 },
    3: { pequeno: true },
  },
};

test('CAF agregado do externo: pisos, sem mediana, campo quase e grupo suprimido somem', () => {
  const r = cafAgregadoExterno(copia, null, [1, 2, 3]);
  assert.equal(r.agregadoExterno, true);
  assert.equal(r.pequenos, 1);
  assert.deepEqual(r.caf['2025-10'], { v: 52, parcial: true }); // município pequeno: desconhecido
  assert.equal(r.vencer, undefined); // retidos juntos no 2 (podem ser grandes)
  assert.equal(r.pronaf, undefined); // grupo inteiro suprimido no 2
  assert.equal(r.idr, undefined); // "quase" no 1
  assert.equal(r.mo.contratada, undefined); // null não é célula pequena ali
  assert.deepEqual(r.mo.familiar, { v: 120, parcial: true });
  assert.deepEqual(r.mulheres, { v: 9, parcial: true });
  assert.deepEqual(r.produtos.map((p) => [p.p, p.v]), [['Soja', 11], ['Milho', 4]]);
  for (const k of ['renda', 'painel', 'idade', 'fora_pct', 'n_prod', 'area', 'posse', 'grupos', 'escolaridade']) assert.equal(k in r, false, k);
  assert.equal(cafAgregadoExterno(copia, null, [1]), null); // município segue a ficha municipal
});

test('SUSAF agregado do externo: adesão conta, estabelecimentos piso, sem mapa fica fora', () => {
  const d = { municipios: { 1: { adesao: 'consorcio', estabelecimentos: 4 }, 2: { adesao: 'sim-proprio', estabelecimentos: null },
    3: { adesao: 'sim-proprio', estabelecimentos: null, sem_mapa: true } } };
  assert.deepEqual(susafAgregadoExterno(d, [1, 2, 3, 4]), { dataMapa: undefined, fonte: undefined, n: 4, aderiram: 3,
    viaConsorcio: 1, estabelecimentos: 5, parcial: true });
});

// Com a base completa no disco (máquina do build): o piso nunca passa do valor verdadeiro.
const COMPLETO = 'data/privado/caf-municipios.json';
const EXTERNO = 'data/privado/externo/caf-municipios.json';
test('dados reais: piso do externo nunca passa do total verdadeiro (regionais e estado)', { skip: !(existsSync(COMPLETO) && existsSync(EXTERNO)) }, () => {
  const full = JSON.parse(readFileSync(COMPLETO, 'utf8'));
  const ext = JSON.parse(readFileSync(EXTERNO, 'utf8'));
  const recortes = [...Object.values(full.regionais).map((r) => [r.municipios, r]), [Object.keys(full.municipios), full.estado]];
  let checados = 0;
  for (const [cods, real] of recortes) {
    const r = cafAgregadoExterno(ext, null, cods);
    for (const [k, o] of Object.entries(r.caf)) if (o.v !== null) { assert.ok(o.v <= real.caf[k], `caf ${k}`); checados += 1; }
    for (const p of r.produtos) {
      const v = (real.produtos ?? []).find((x) => x.p === p.p)?.n;
      if (v !== undefined && p.v !== null) { assert.ok(p.v <= v, p.p); checados += 1; }
    }
    for (const k of ['mulheres', 'jovens', 'membros', 'aposent', 'bolsa', 'escol_baixa']) {
      if (r[k] && r[k].v !== null && typeof real[k] === 'number') { assert.ok(r[k].v <= real[k], k); checados += 1; }
    }
  }
  assert.ok(checados > 100);
});

test('servidor: recorte com todos os municípios usa o bloco estado do build', async () => {
  const { recorteCaf } = await import('./cafFamilias.js');
  const d = { estado: { caf: { '2025-10': 9 } }, municipios: { 1: { caf: { '2025-10': 4 } }, 2: { caf: { '2025-10': 5 } } },
    regionais: { R: { municipios: ['1'], caf: {} } } };
  assert.equal(recorteCaf(d, [2, 1]), d.estado);
  assert.equal(recorteCaf(d, [1]), d.municipios[1]);
  assert.equal(recorteCaf(d, [1, 3]), null);
});
