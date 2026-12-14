import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  adaparExterno, cafExterno, cafMunicipiosExterno, cafPjExterno, grupoDisjunto, indicadoresExterno, somaSup, subconta, sup,
  susafExterno, ursGetecExterno,
} from './resumosExternos.js';

test('sup: 1 e 2 viram null; 0, 3 e não-número passam', () => {
  assert.deepEqual([0, 1, 2, 3, 10, null, 'x'].map(sup), [0, null, null, 3, 10, null, 'x']);
});

const BASE = {
  caf: { '2024-07': 40, '2025-10': 50 }, dap: { '2025-10': 1 }, familias: { '2025-10': 51 }, mulheres: 1, jovens: 5,
  publico: { quilombolas: 2, indigenas: 0 }, pronaf: { A: 0, B: 9, V: 1 },
  produtos: [{ p: 'Leite', n: 2, v: 9000 }, { p: 'Milho', n: 4, v: 100 }],
  renda: { rt: 5, rd: 4, rha: 3, ha: 2, rt24: 5, rd24: 4, rha24: 3, var_rt: 1, var_rd: 1, var_rha: 1 },
  painel: { n: 30, rt: 1, rt24: 1, rha: 1, rha24: 1, var_rt: 1, var_rha: 1 },
  area: { media: 12, mediana: 10, total: 24, faixas: [{ f: '0-5', n: 20 }, { f: '5-10', n: 1 }], multi: 0, acima: 0, teto: 1000 },
  posse: { por: [{ c: 'Proprietário', n: 2, ha: 24 }], mista: 0 }, grupos: [1, 0, 7], escolaridade: { Analfabeto: 1 },
  local_area: { Rural: 49 }, idade_faixas: [{ f: '<30', n: 1 }], mo: { familiar: 90, contratada: 7, com_contratada: 2 },
  idade: 51, n_prod: 2, fora_pct: 10, membros: 120, n_produtos: 9, segredo_novo: 1,
};

test('CAF: só campos da lista; sem blocos que somam ao total', () => {
  const m = cafExterno(BASE);
  for (const k of ['posse', 'area', 'grupos', 'escolaridade', 'local_area', 'idade_faixas', 'familias', 'segredo_novo']) {
    assert.equal(k in m, false, `${k} não pode sair`);
  }
  assert.deepEqual(m.dap, { '2025-10': null });
  assert.equal(m.mulheres, null);
  assert.deepEqual(m.publico, { quilombolas: null, indigenas: 0 }); // resto 48 - 1 suprimida: não fixa
  assert.deepEqual(m.produtos, [{ p: 'Milho', n: 4, v: 100 }]); // produto de 1-2 famílias sai inteiro
  assert.deepEqual(m.mo, { familiar: 90, com_contratada: null, contratada: null }); // contratada sobre 2 famílias
});

test('CAF: membros - familiar não pode dar 1-2; complemento vai para `quase`', () => {
  const m = cafExterno({ ...BASE, membros: 91, mo: { familiar: 90, contratada: 0, com_contratada: 0 }, idr: 49 });
  assert.equal(m.mo.familiar, null);
  assert.equal(m.idr, null);
  assert.deepEqual(m.quase.sort(), ['idr', 'mo.familiar']);
  assert.equal('quase' in cafExterno({ ...BASE, mulheres: 10 }) && cafExterno({ ...BASE, mulheres: 10 }).quase.includes('mulheres'), false);
});

test('subconta: some se a parte ou o complemento der 1 ou 2', () => {
  assert.deepEqual([subconta(1, 50), subconta(48, 50), subconta(49, 50), subconta(50, 50), subconta(10, 50)], [null, null, null, 50, 10]);
  // Total já suprimido (1-2): o complemento não revela nada além do "<3" do total.
  assert.deepEqual([subconta(0, 2), subconta(2, 2), subconta(0, 1)], [0, null, 0]);
});

test('grupo disjunto: some inteiro quando a subtração fixaria a célula (Pronaf da auditoria)', () => {
  // N=10, B=6, V=3 visíveis, A=1 suprimido: resto 1 = 1 suprimida -> A seria exatamente 1.
  assert.equal(grupoDisjunto({ A: 1, B: 6, V: 3 }, ['A', 'B', 'V'], 10), null);
  // Sem célula suprimida, mas o resto (sem Pronaf) é 1: também some.
  assert.equal(grupoDisjunto({ A: 3, B: 6, V: 0 }, ['A', 'B', 'V'], 10), null);
  // Resto grande: célula suprimida fica "<3" e o resto passa.
  assert.deepEqual(grupoDisjunto({ A: 1, B: 6, V: 3 }, ['A', 'B', 'V'], 40), { A: null, B: 6, V: 3 });
});

test('CAF: cada estatística na sua base (2024, área > 0, painel, ativas)', () => {
  const m24 = cafExterno({ ...BASE, caf: { '2024-07': 2, '2025-10': 50 } });
  assert.equal(m24.renda.rt, 5);
  assert.equal(m24.renda.rt24, null);
  assert.equal(m24.renda.var_rt, null);
  assert.equal('rha24' in m24.renda, false); // sem base conhecida: não sai
  // "Sem área" não conta como família com área (caso 4118303 da auditoria).
  const area = cafExterno({ ...BASE, area: { ...BASE.area, faixas: [{ f: 'Sem área', n: 40 }, { f: 'Até 5 ha', n: 2 }], acima: 0 } });
  assert.deepEqual([area.renda.rha, area.renda.ha], [null, null]);
  assert.equal(cafExterno({ ...BASE, painel: { ...BASE.painel, n: 2 } }).painel, null);
  assert.equal(cafExterno({ ...BASE, painel: { ...BASE.painel, n: 39 } }).painel, null); // 2024 - painel = 1
  assert.equal('rha' in cafExterno(BASE).painel, false);
});

test('CAF: lacunas da auditoria final (vencer+vencidas, produto x com_producao, idade sem base)', () => {
  const v = cafExterno({ ...BASE, vencer: 30, vencidas: 19 }); // resto 50 - 49 = 1
  assert.deepEqual([v.vencer, v.vencidas], [null, null]);
  const p = cafExterno({ ...BASE, com_producao: 5, produtos: [{ p: 'Milho', n: 4, v: 1 }] }); // 5 - 4 = 1
  assert.deepEqual(p.produtos, []);
  assert.equal(cafExterno({ ...BASE, idade_faixas: [{ f: '<30', n: 2 }] }).idade, null);
});

test('CAF PJ: município com menos de 3 famílias só traz o fato', () => {
  const d = cafPjExterno({ tipos: ['A'], municipios: { 1: { pj: { A: 4 }, associadas: 0 } } }, { 1: 2, 2: 1, 3: 40 });
  assert.deepEqual([d.municipios[1], d.municipios[2], d.municipios[3]], [{ pequeno: true }, { pequeno: true }, undefined]);
});

test('CAF: município com menos de 3 famílias só mostra que é pequeno (nem os zeros)', () => {
  assert.deepEqual(cafExterno({ ...BASE, caf: { '2024-07': 9, '2025-10': 2 } }), { pequeno: true });
});

test('CAF: arquivo sem regionais nem estado', () => {
  const d = cafMunicipiosExterno({ fonte: 'f', grupos: ['a'], estado: BASE, regionais: { X: BASE }, municipios: { 1: BASE } });
  assert.equal('regionais' in d, false);
  assert.equal('estado' in d, false);
  assert.ok(d.municipios[1]);
});

test('CAF PJ: sem lista de PJ e sem total; famílias sócias com complemento', () => {
  const d = cafPjExterno({ fonte: 'f', referencia: 'r', tipos: ['A', 'B'], pj: [{ familias: ['123'] }],
    municipios: { 4100001: { pj: { A: 1, B: 4 }, associadas: 9 }, 4100002: { pj: {}, associadas: 9 },
      4205001: { pj: {}, associadas: 0 } } }, { 4100001: 40, 4100002: 10 });
  assert.equal(d.municipios[4100002].associadas, null); // 10 - 9 = 1 família de fora
  assert.equal('pj' in d, false);
  assert.deepEqual(d.municipios[4100001], { pj: { A: null, B: 4 }, associadas: 9 });
  assert.equal(4205001 in d.municipios, false); // fora do Paraná não sai
});

test('SUSAF: sem responsável, telefone e e-mail', () => {
  const d = susafExterno({ fonte: 'f', dataMapa: 'x', consorcios: { C: { responsavel: 'Fulano', telefone: '1', email: 'a@b' } },
    municipios: { 1: { adesao: 'sim', estabelecimentos: 2, suspenso: false, sim: { responsavel: 'B' } } } });
  assert.doesNotMatch(JSON.stringify(d), /Fulano|responsavel|telefone|email|consorcios/);
  assert.deepEqual(d.municipios[1], { adesao: 'sim', suspenso: false, estabelecimentos: null });
  const semMapa = susafExterno({ municipios: { 1: { adesao: 'municipal', estabelecimentos: null } } });
  assert.equal(semMapa.municipios[1].sem_mapa, true);
});

test('ADAPAR: só atividades (sem grupos DAP/CAF, que somam ao mesmo total)', () => {
  const d = adaparExterno({ grupos: ['x'], atividades: ['a', 'b'], municipios: { 1: { g: [3], a: [1, 2] } } });
  assert.deepEqual(d.grupos, []);
  assert.deepEqual(d.municipios[1], { a: [null, null] });
});

test('indicadores: parte aberta separada do IDR, sem total; km passa', () => {
  // Com o total publicado, total - contagem aberta (SIGSIF/OSM) daria o IDR exato.
  const m = indicadoresExterno({ municipios: { 1: { agro_total: 10, agro_idr: 2, km_total: 1.5, extra: 9 } } }).municipios[1];
  assert.equal('agro_total' in m, false);
  assert.deepEqual([m.agro_sif, m.agro_idr, m.km_total, 'extra' in m], [8, null, 1.5, false]);
});

test('GETEC: só contagem por projeto, sem total, produtor nem coordenada', () => {
  const f = (ibge, projeto) => ({ geometry: { type: 'Point', coordinates: [-50, -25] },
    properties: { Produtor: 'Fulano', ibge, Projeto: projeto, 'Checagem da coordenada': 'ok' } });
  const d = ursGetecExterno({ features: [f('1', 'Leite'), f('1', 'Leite'), f('1', 'Leite'), f('1', 'Café')] });
  assert.doesNotMatch(JSON.stringify(d), /Fulano|coordinates|-25|"total"|comPonto/);
  assert.deepEqual(d.municipios['1'], { projetos: { Leite: 3, Café: null } });
});

test('somaSup: piso com supressão; uma célula só suprimida fica null; vazio é 0', () => {
  assert.equal(somaSup([3, null, 4]), 8);
  assert.equal(somaSup([null, null]), 2);
  assert.equal(somaSup([null]), null);
  assert.equal(somaSup([0, null]), 1);
  assert.equal(somaSup([3, 4]), 7);
  assert.equal(somaSup([]), 0);
});

// Varredura da cópia gerada (data/privado/externo/, fora do git; roda onde ela existe).
// Todo número é tratado como contagem, salvo as chaves isentas (medianas, renda,
// percentuais, km, metadados), e nenhum pode ser 1 ou 2.
const DIR = new URL('../../data/privado/externo/', import.meta.url);
const PROIBIDO = /produtor|cpf|cnpj|"nome|telefone|email|responsavel|endereco|coordinates|nr_caf|"familias"|"regionais"|"estado"|"posse"|"escolaridade"|"faixas"|"idade_faixas"|"local_area"|"comPonto"|"total"/i;
const ISENTAS = new Set(['rt', 'rd', 'rha', 'ha', 'rt24', 'rd24', 'rha24', 'var_rt', 'var_rd', 'var_rha', 'v', 'fora_pct',
  'n_prod', 'idade', 'ipca', 'vence_dias', 'km_total', 'km_rural', 'km_conv', 'n_produtos', 'familiar', 'contratada', 'membros',
  'agro_sif', // contagem de fonte aberta (SIGSIF/MAPA + OSM): quem quiser refaz
]);

function pequenas(v, chave, achados, caminho) {
  if (typeof v === 'number') { if (!ISENTAS.has(chave) && (v === 1 || v === 2)) achados.push(caminho); return; }
  if (Array.isArray(v)) v.forEach((x, i) => pequenas(x, chave, achados, `${caminho}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) pequenas(x, k, achados, `${caminho}.${k}`);
}

test('cópia do externo: sem campo pessoal, sem bloco que soma a total e sem contagem 1-2', { skip: !existsSync(DIR) && 'sem data/privado/externo' }, () => {
  const nomes = readdirSync(DIR);
  assert.ok(nomes.length >= 6);
  for (const nome of nomes) {
    const txt = readFileSync(new URL(nome, DIR), 'utf8');
    assert.doesNotMatch(txt, PROIBIDO, `${nome} tem campo proibido`);
    const achados = [];
    pequenas(JSON.parse(txt), '', achados, nome);
    assert.deepEqual(achados.slice(0, 5), [], `${nome}: contagem 1-2 em ${achados.length} células`);
  }
});

// Ataque por subtração na cópia real do CAF (o mesmo da auditoria de 2026-12-13):
// nenhuma célula suprimida fixada e nenhum complemento de 1 ou 2.
test('cópia do CAF: subtração não fixa célula nem revela complemento pequeno', { skip: !existsSync(new URL('caf-municipios.json', DIR)) && 'sem cópia' }, () => {
  const d = JSON.parse(readFileSync(new URL('caf-municipios.json', DIR), 'utf8'));
  const peq = (v) => v === 1 || v === 2;
  const falhas = [];
  for (const [ibge, m] of Object.entries(d.municipios)) {
    if (m.pequeno) continue;
    const N = Object.entries(m.caf).sort(([a], [b]) => a.localeCompare(b)).at(-1)[1];
    for (const g of ['pronaf', 'publico', 'atividade']) {
      if (!m[g]) continue;
      const vals = Object.values(m[g]);
      const s = vals.filter((v) => v === null).length;
      const resto = N - vals.reduce((a, v) => a + (v ?? 0), 0);
      if ((s > 0 && resto === s) || (s === 0 && peq(resto))) falhas.push(`${ibge}.${g}`);
    }
    for (const k of ['vencer', 'vencidas', 'mulheres', 'escol_baixa', 'nao_prop', 'aposent', 'bolsa', 'idr', 'com_producao']) {
      if (typeof m[k] === 'number' && peq(N - m[k])) falhas.push(`${ibge}.${k}`);
    }
    for (const p of m.produtos ?? []) if (peq(N - p.n) || peq(p.n)) falhas.push(`${ibge}.produto`);
    if (m.painel && (peq(N - m.painel.n) || peq((m.caf['2024-07'] ?? 0) - m.painel.n))) falhas.push(`${ibge}.painel`);
    if (m.mo && typeof m.mo.com_contratada === 'number' && peq(N - m.mo.com_contratada)) falhas.push(`${ibge}.mo`);
    if (m.mo && typeof m.mo.familiar === 'number' && peq(m.membros - m.mo.familiar)) falhas.push(`${ibge}.mo.familiar`);
    if (typeof m.jovens === 'number' && peq(m.membros - m.jovens)) falhas.push(`${ibge}.jovens`);
  }
  assert.deepEqual(falhas.slice(0, 5), [], `${falhas.length} falhas`);
});
