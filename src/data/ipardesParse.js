// src/data/ipardesParse.js
//
// Funções puras do coletor do IPARDES (scripts/build_ipardes.mjs): a BDE do
// IPARDES (BDEweb) hoje é um conjunto de pastas do Tableau Public, e cada aba
// sai em CSV "longo" (Ano, Assunto, Município, Região, Valor, Variável), com
// número no formato pt-BR e "-" / "..." / "X" para dado ausente ou sigiloso.

/** CSV (RFC 4180, aspas duplas) -> array de linhas (arrays de texto). */
export function parseCsv(texto) {
  const linhas = [];
  let linha = [];
  let campo = '';
  let aspas = false;
  const s = String(texto ?? '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspas) {
      if (c === '"' && s[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') { linha.push(campo); campo = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      linha.push(campo);
      if (linha.some((x) => x !== '')) linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((x) => x !== '')) linhas.push(linha);
  return linhas;
}

/** CSV -> objetos pelo cabeçalho. */
export function csvObjetos(texto) {
  const [cab, ...linhas] = parseCsv(texto);
  if (!cab) return [];
  return linhas.map((l) => Object.fromEntries(cab.map((k, i) => [k.trim(), l[i] ?? ''])));
}

/** "1.001.174,451" -> 1001174.451; "-", "...", "X", "" -> null. */
export function numeroBr(v) {
  const t = String(v ?? '').trim();
  if (!t || /^[-.X…]+$/i.test(t)) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Nome de município comparável: sem acento, minúsculo, sem pontuação e apóstrofo. */
export const chaveNome = (nome) => String(nome ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Coluna do município (o IPARDES grafa "Município", "Município/Estado" ou "Muncípio/Estado"). */
export function colunaMunicipio(linha) {
  return Object.keys(linha).find((k) => /^mun.*pio/i.test(k)) ?? null;
}

/** Coluna do valor (pivô do Tableau ou nome da própria medida quando a aba tem uma só). */
export function colunaValor(linha) {
  const k = Object.keys(linha);
  return k.find((c) => /^Valores de campo/i.test(c))
    ?? k.find((c) => !['Ano', 'Assunto', 'Variável', 'Região a que Pertence'].includes(c) && !/^mun.*pio/i.test(c))
    ?? null;
}

/**
 * Linhas de uma aba -> {ibge: {variável: {ano, v}}}, com o valor não nulo
 * mais recente de cada variável (um ano novo pode vir vazio para parte dos
 * municípios). `ibgeDe(nome)` resolve o código; "Estado do Paraná" vai em
 * `estado`. Nomes sem código voltam em `semCodigo` para o log do coletor.
 */
export function porMunicipio(linhas, ibgeDe) {
  const porIbge = {};
  const estado = {};
  const semCodigo = new Set();
  for (const l of linhas) {
    const cm = colunaMunicipio(l);
    const cv = colunaValor(l);
    if (!cm || !cv) continue;
    const ehEstado = /estado do paran/i.test(l[cm]);
    const ibge = ehEstado ? null : ibgeDe(l[cm]);
    if (!ibge && !ehEstado) {
      semCodigo.add(l[cm]);
      continue;
    }
    const v = numeroBr(l[cv]);
    if (v === null) continue;
    const ano = Number(l.Ano) || null;
    const variavel = l['Variável'] || cv;
    const alvo = ehEstado ? estado : (porIbge[ibge] ??= {});
    const atual = alvo[variavel];
    if (!atual || (ano ?? 0) > (atual.ano ?? 0)) alvo[variavel] = { ano, v };
  }
  return { porIbge, estado, semCodigo: [...semCodigo] };
}

/** Linhas -> {ibge: {variável: {ano: v}}} (série completa, para projeção e população por ano). */
export function seriePorMunicipio(linhas, ibgeDe) {
  const out = {};
  for (const l of linhas) {
    const cm = colunaMunicipio(l);
    const cv = colunaValor(l);
    const ibge = cm && cv ? ibgeDe(l[cm]) : null;
    const v = ibge ? numeroBr(l[cv]) : null;
    if (v === null) continue;
    const variavel = l['Variável'] || cv;
    ((out[ibge] ??= {})[variavel] ??= {})[Number(l.Ano)] = v;
  }
  return out;
}

/** {ano, v} da variável cujo nome começa por `prefixo` (as do IPARDES carregam a unidade no fim). */
export function porPrefixo(vars, prefixo) {
  const k = Object.keys(vars ?? {}).find((v) => v.startsWith(prefixo));
  return k === undefined ? null : vars[k];
}

/** Arredonda para `casas` decimais, preservando null. */
export const arred = (v, casas = 0) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** casas) / 10 ** casas);

/** Quebras de classe por quantis (n classes) dos valores finitos, sem repetidas. */
export function quantis(valores, n = 5) {
  const v = valores.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return [];
  const q = [];
  for (let i = 1; i < n; i++) q.push(v[Math.min(v.length - 1, Math.floor((i * v.length) / n))]);
  return [...new Set(q)];
}
