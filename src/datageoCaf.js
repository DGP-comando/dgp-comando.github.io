// src/datageoCaf.js
//
// HTML do CAF (MDA) no painel da ficha: a seção "Agricultura familiar · CAF"
// da ficha municipal/regional (`secaoCaf`, agregado de getCaf) e o cadastro
// completo de uma família (`familiaHtml`, clique na camada). Mesmas classes
// do painel (.fx-section, .fx-bar-*, .fx-dim, .fx-sub, .fx-warn).
//
// O cadastro da família é dado pessoal (LGPD): só chega aqui pelo bucket
// privado, com usuário liberado. O hover da camada mostra só nome, produto,
// renda e área (para o técnico achar a família); CPF e contato, só no clique.

import { CAF_CORES, periodo, variacao } from './data/cafFamilias.js';
import { semPrivado } from './data/acessoExterno.js';

const esc = (t) =>
  String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Célula suprimida da cópia do externo (contagem 1-2, resumosExternos.js) chega como null.
const SUPRIMIDA = '<3';
const n = (v, casas = 0) => (v === null && semPrivado() ? SUPRIMIDA
  : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const brl = (v) => (Number.isFinite(Number(v)) && v !== null ? `R$ ${n(v)}` : '—');
const pct = (parte, total) => (parte === null && semPrivado() ? SUPRIMIDA : parte !== null && total > 0 ? `${n((parte / total) * 100, 1)}%` : '—');
const data = (iso) => (iso ? esc(String(iso).slice(0, 10).split('-').reverse().join('/')) : '—');
const section = (title, body) => `<section class="fx-section"><h3>${esc(title)}</h3>${body}</section>`;
const PEQUENA = 20; // abaixo disso a variação da mediana é ruído
const VISIVEIS = 8; // produtos à vista; o resto da lista abre em "mais produtos"
const POSSE_VISIVEIS = 6; // condições de posse à vista (o MDA tem ~15)
// `?? 0` transformaria célula suprimida (null) em 0; z só cobre o ausente.
// Contagem que existe (0, null = "<3" ou número): mostra; ausente: some.
const tem = (v) => v !== undefined && v !== 0;
const z = (v) => (v === undefined ? 0 : v);
const sub = (t) => `<div class="fx-sub" style="margin-top:8px">${t}</div>`;

/**
 * Barras de contagem ([{label, n, cor?, extra?}]): comprimento pelo nº de
 * famílias, valor "n · x%" sobre `total` (sem total, só n). `maior` fixa a
 * escala quando a lista sai em dois blocos.
 */
function barras(linhas, total, cor = '#a3e635', maior = Math.max(1, ...linhas.map((l) => l.n))) {
  return linhas.map((l) => {
    const p = total > 0 && l.n !== null ? ` · ${n((l.n / total) * 100)}%` : '';
    const dica = `${l.label}: ${n(l.n)} famílias${total > 0 ? ` (${pct(l.n, total)})` : ''}${l.extra ? ` · ${l.extra}` : ''}`;
    return `<div class="fx-bar-row" title="${esc(dica)}"><span class="fx-bar-label fx-bar-label-wide">${esc(l.label)}</span>` +
      `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${Math.round((l.n / maior) * 100)}%;background:${l.cor ?? cor}"></span></span>` +
      `<span class="fx-bar-val fx-bar-val-wide" style="flex-basis:88px">${n(l.n)}${p}</span></div>`;
  }).join('');
}

/** Produtos por nº de famílias que os declaram: os primeiros à vista, o resto recolhido. */
function produtosHtml(c, ativas) {
  // Extração antiga só traz `top` (5 maiores por renda): serve, reordenado pela contagem.
  const lista = (c.produtos ?? [...(c.top ?? [])].sort((a, b) => b.n - a.n)).filter((t) => t.n > 0);
  if (!lista.length) return [];
  const linha = (t) => ({ label: t.p, n: t.n, extra: `renda declarada ${brl(t.v)}` });
  const vista = lista.slice(0, VISIVEIS).map(linha);
  const resto = lista.slice(VISIVEIS).map(linha);
  const fora = (c.n_produtos ?? lista.length) - lista.length;
  const escala = Math.max(1, ...lista.map((t) => t.n));
  const out = [sub('Todos os produtos · nº de famílias que declaram (% das CAF ativas)'), barras(vista, ativas, undefined, escala)];
  if (resto.length) {
    out.push(`<details><summary class="fx-dim" style="cursor:pointer">mais ${n(resto.length)} produtos</summary>${barras(resto, ativas, undefined, escala)}</details>`);
  }
  const maior = [...lista].sort((a, b) => b.v - a.v)[0];
  out.push('<div class="fx-dim">' + [
    c.com_producao !== undefined ? ((c.quase ?? []).includes('com_producao') ? 'quase todas as famílias com produção declarada'
      : `${n(c.com_producao)} famílias com produção declarada (${pct(c.com_producao, ativas)})`) : '',
    c.n_produtos ? `${n(c.n_produtos)} produtos diferentes${fora > 0 ? ` (${n(fora)} fora da lista)` : ''}` : '',
    `${c.n_prod === null ? '—' : n(z(c.n_prod))} por família (mediana)`,
    maior ? `maior renda declarada: ${esc(maior.p)}, ${brl(maior.v)}` : '',
  ].filter(Boolean).join(' · ') + '. Uma família conta em cada produto que declara.</div>');
  return out;
}

/**
 * Produto principal de cada família (maior renda dentro do estabelecimento):
 * os mesmos grupos, ordem e cores da legenda da camada, inclusive os zerados.
 */
function principalHtml(c, meta, ativas) {
  const linhas = (meta.grupos ?? []).map((label, i) => ({ label, n: z(c.grupos?.[i]), cor: CAF_CORES[i] }));
  if (!c.grupos || !linhas.length) return [];
  return [sub('Produto principal da família · grupos da legenda da camada'), barras(linhas, ativas),
    '<div class="fx-dim">Cada família conta uma vez, no produto de maior renda dentro do estabelecimento.</div>'];
}

/** Condição de posse: famílias pelo imóvel principal, hectares de todas as áreas. */
function posseHtml(c, ativas) {
  const por = (c.posse?.por ?? []).filter((x) => x.n > 0 || x.ha > 0);
  if (!por.length) return [];
  const ha = por.reduce((s, x) => s + x.ha, 0);
  const linhas = por.filter((x) => x.n > 0).map((x) => ({ label: x.c, n: x.n, extra: `${n(x.ha, 1)} ha em áreas nessa condição` }));
  const escala = Math.max(1, ...linhas.map((l) => l.n));
  const resto = linhas.slice(POSSE_VISIVEIS);
  const out = [sub('Condição de posse da terra (imóvel principal)'), barras(linhas.slice(0, POSSE_VISIVEIS), ativas, '#38bdf8', escala)];
  if (resto.length) {
    out.push(`<details><summary class="fx-dim" style="cursor:pointer">mais ${n(resto.length)} condições</summary>${barras(resto, ativas, '#38bdf8', escala)}</details>`);
  }
  // Fatias de área abaixo de 1% não entram no texto (seguem na dica de cada barra).
  const areas = por.filter((x) => ha > 0 && x.ha / ha >= 0.01).sort((a, b) => b.ha - a.ha).map((x) => `${esc(x.c.toLowerCase())} ${pct(x.ha, ha)}`);
  out.push(`<div class="fx-dim">Da área declarada (${n(ha)} ha, todas as áreas): ${areas.join(' · ')}` +
    (c.posse.mista ? ` · ${n(c.posse.mista)} famílias (${pct(c.posse.mista, ativas)}) têm áreas em mais de uma condição` : '') + '</div>');
  return out;
}

/** Área por família: média, mediana, total e faixas. */
function areasResumoHtml(c, ativas) {
  const a = c.area;
  if (!a) return [];
  const out = [sub('Área das famílias'),
    `<div>Média <b>${a.media !== null ? n(a.media, 1) : '—'} ha</b> · mediana <b>${a.mediana !== null ? n(a.mediana, 1) : '—'} ha</b> ` +
    `<span class="fx-dim">(famílias com área)</span> · total <b>${n(a.total)} ha</b></div>`,
    barras((a.faixas ?? []).filter((x) => x.n > 0).map((x) => ({ label: x.f, n: x.n })), ativas, '#fbbf24')];
  const loc = Object.entries(c.local_area ?? {}).filter(([, v]) => v).map(([k, v]) => `${esc(k.toLowerCase())} ${pct(v, ativas)}`);
  if (a.acima) {
    out.push(`<div class="fx-warn">${n(a.acima)} famílias declaram mais de ${n(a.teto)} ha</div>` +
      '<div class="fx-dim">Em geral a área do assentamento inteiro: ficam fora da média, da mediana, do total, das faixas e dos hectares por posse.</div>');
  }
  out.push('<div class="fx-dim">' + [
    `${n(z(a.multi))} famílias (${pct(a.multi, ativas)}) com mais de uma área`,
    loc.length ? `localização do imóvel principal: ${loc.join(' · ')}` : '',
  ].filter(Boolean).join(' · ') + '</div>');
  return out;
}

/** "▲ 3,3%" verde / "▼ 4,1%" vermelho / "" sem variação. */
export function seta(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  if (Math.abs(v) < 0.05) return '<span class="fx-dim">= 0%</span>';
  const sobe = v > 0;
  return `<span style="color:${sobe ? '#22c55e' : '#ef4444'}">${sobe ? '▲' : '▼'} ${n(Math.abs(v), 1)}%</span>`;
}

const serie = (obj) => Object.entries(obj ?? {})
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([k, v]) => `${periodo(k)} <b>${n(v)}</b>`)
  .join(' → ');

function linhaRenda(rotulo, atual, ant, painel, painelAnt, painelN, unidade = '') {
  if (atual === null || atual === undefined) return '';
  const p = painelN >= PEQUENA && painel !== null && painel !== undefined
    ? ` · mesmas famílias ${seta(variacao(painelAnt, painel))}`
    : '';
  return `<div>${esc(rotulo)}: <b>${brl(atual)}${unidade}</b> ${seta(variacao(ant, atual))}${p}</div>`;
}

// ------------------------------------------------------------ regional/estado do externo

/** Piso {v, parcial} (agregadoExterno.js): "pelo menos N", "<3" ou ''. */
const pm = (o) => (o === undefined ? '' : o.v === null ? SUPRIMIDA : `${o.parcial && o.v > 0 ? 'pelo menos ' : ''}${n(o.v)}`);
const seriePiso = (obj) => Object.entries(obj ?? {}).sort(([a], [b]) => a.localeCompare(b))
  .map(([k, o]) => `${periodo(k)} <b>${pm(o)}</b>`).join(' → ');

/**
 * CAF da regional/estado para o externo: só contagens somadas da cópia
 * municipal, como piso. Medianas, rendas e percentuais ficam na ficha municipal.
 */
export function secaoCafAgregadoExterno(c) {
  const rows = [];
  const ref = periodo(c.meta.referencia);
  const chaves = Object.keys(c.caf ?? {}).sort();
  const ativas = c.caf?.[chaves.at(-1)];
  rows.push(`<div>Famílias com CAF ativa: <b>${pm(ativas)}</b> <span class="fx-dim">(${ref})</span>` +
    (c.vencer?.v ? ` · <span class="fx-warn">${pm(c.vencer)} vencem em 6 meses</span>` : '') + '</div>');
  const extra = [c.vencidas?.v ? `<span class="fx-warn">${pm(c.vencidas)} ativas com validade vencida</span>` : '',
    c.inativas?.v ? `${pm(c.inativas)} inativas no cadastro (fora das contagens)` : ''].filter(Boolean);
  if (extra.length) rows.push(`<div class="fx-sub">${extra.join(' · ')}</div>`);
  rows.push(`<div class="fx-sub">CAF: ${seriePiso(c.caf)}</div>`);
  rows.push(`<div class="fx-sub">DAP: ${seriePiso(c.dap)} <span class="fx-dim">(a DAP deixou de valer em 2025)</span></div>`);
  const lista = (c.produtos ?? []).map((t) => ({ label: t.p, v: t.v, txt: pm(t) }));
  if (lista.length) {
    const escala = Math.max(1, ...lista.map((t) => t.v ?? 1));
    const barra = (t) => `<div class="fx-bar-row" title="${esc(`${t.label}: ${t.txt} famílias`)}"><span class="fx-bar-label fx-bar-label-wide">${esc(t.label)}</span>` +
      `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${Math.round(((t.v ?? 1) / escala) * 100)}%;background:#a3e635"></span></span>` +
      `<span class="fx-bar-val fx-bar-val-wide" style="flex-basis:88px">${t.txt}</span></div>`;
    rows.push(sub('Produtos · nº de famílias que declaram'), lista.slice(0, VISIVEIS).map(barra).join(''));
    if (lista.length > VISIVEIS) {
      rows.push(`<details><summary class="fx-dim" style="cursor:pointer">mais ${n(lista.length - VISIVEIS)} produtos</summary>${lista.slice(VISIVEIS).map(barra).join('')}</details>`);
    }
    if (c.com_producao?.v) rows.push(`<div class="fx-dim">${pm(c.com_producao)} famílias com produção declarada. Uma família conta em cada produto que declara.</div>`);
  }
  const mo = c.mo ?? {};
  const moTxt = [mo.familiar?.v ? `familiar <b>${pm(mo.familiar)}</b> pessoas` : '', mo.contratada?.v ? `contratada <b>${pm(mo.contratada)}</b>` : '',
    mo.com_contratada?.v ? `${pm(mo.com_contratada)} famílias contratam` : ''].filter(Boolean);
  if (moTxt.length) rows.push(`${sub('Mão de obra')}<div>${moTxt.join(' · ')}</div>`);
  if (c.pronaf) rows.push(`<div class="fx-sub" style="margin-top:8px">Pronaf: ${['A', 'B', 'V'].filter((k) => c.pronaf[k]?.v !== 0 && c.pronaf[k]).map((k) => `${k} <b>${pm(c.pronaf[k])}</b>`).join(' · ')}</div>`);
  const rot = { assentados: 'assentados', quilombolas: 'quilombolas', indigenas: 'em terra indígena', pncf: 'PNCF', tradicionais: 'povos tradicionais',
    pescadores: 'pescadores', extrativistas: 'extrativistas', aquicultores: 'aquicultores', silvicultores: 'silvicultores' };
  const pub = [c.publico, c.atividade].flatMap((g) => Object.entries(g ?? {})).filter(([, o]) => o.v !== 0).map(([k, o]) => `${pm(o)} ${rot[k] ?? esc(k)}`);
  if (pub.length) rows.push(`<div class="fx-sub">Público prioritário: ${pub.join(' · ')}</div>`);
  const perfil = [['mulheres', 'mulheres declarantes'], ['jovens', 'jovens 16-29 anos'], ['membros', 'membros das famílias'],
    ['escol_baixa', 'declarantes até o 5º ano ou sem escolaridade'], ['nao_prop', 'não proprietários'], ['aposent', 'com aposentadoria/pensão'],
    ['bolsa', 'com Bolsa Família'], ['idr', 'CAFs emitidas pelo IDR']].filter(([k]) => c[k] && c[k].v !== 0).map(([k, t]) => `${pm(c[k])} ${t}`);
  if (perfil.length) rows.push(`<div class="fx-sub">${perfil.join(' · ')}</div>`);
  if (c.pj) {
    const tipos = Object.entries(c.pj.tipos).filter(([, o]) => o.v !== 0).map(([t, o]) => `${pm(o)} ${esc(t.toLowerCase())}`);
    if (tipos.length || c.pj.associadas) {
      rows.push(`<div class="fx-sub">CAF jurídicas com sede aqui: ${tipos.join(' · ') || '—'}` +
        (c.pj.associadas ? ` · famílias sócias de alguma: <b>${pm(c.pj.associadas)}</b>` : '') + '</div>');
    }
  }
  rows.push(`<div class="fx-dim">Soma das fichas municipais com supressão (LGPD): contagem de 1 ou 2 entra como 1, ` +
    `município com menos de 3 famílias (${n(c.pequenos)}) fica de fora, e campo retido em algum município não aparece. ` +
    'Medianas, rendas e percentuais só na ficha de cada município.</div>');
  rows.push(`<div class="fx-dim">MDA · CAF PF, extração de ${data(c.meta.referencia)} (acesso restrito)</div>`);
  return section('Agricultura familiar · CAF (MDA)', rows.join(''));
}

/** Seção da ficha municipal/regional. `c` = getCaf(ibges); null omite. */
export function secaoCaf(c) {
  if (c?.agregadoExterno) return secaoCafAgregadoExterno(c);
  if (c?.pequeno) {
    return section('Agricultura familiar · CAF (MDA)', '<div>Menos de 3 famílias com CAF ativa: resumo suprimido (LGPD).</div>');
  }
  if (!c?.caf) return null;
  const { meta } = c;
  // Cópia do externo: campo em `quase` foi retido porque falta 1 ou 2 para o total.
  const Q = new Set(c.quase ?? []);
  const qn = (k, v) => (Q.has(k) ? 'quase todas' : n(v));
  const qp = (k, v, t) => (Q.has(k) ? 'quase todas' : pct(v, t));
  const ativas = z(c.caf['2025-10']);
  const ref = periodo(meta.referencia);
  const ant = periodo(meta.anterior);
  const rows = [];
  rows.push(`<div>Famílias com CAF ativa: <b>${n(ativas)}</b> <span class="fx-dim">(${ref})</span>` +
    (tem(c.vencer) ? ` · <span class="fx-warn">${qn('vencer', c.vencer)} vencem em 6 meses</span>` : '') + '</div>');
  if (tem(c.vencidas) || tem(c.inativas)) {
    rows.push('<div class="fx-sub">' + [
      tem(c.vencidas) ? `<span class="fx-warn">${qn('vencidas', c.vencidas)} ativas com validade vencida</span>` : '',
      tem(c.inativas) ? `${n(c.inativas)} inativas no cadastro (fora das contagens)` : '',
    ].filter(Boolean).join(' · ') + '</div>');
  }
  const fam = c.familias ?? {};
  if (fam['2023-11']) {
    rows.push(`<div>Com cadastro (CAF ou DAP): ${periodo('2023-11')} <b>${n(fam['2023-11'])}</b> → ${ref} <b>${n(fam['2025-10'])}</b> ` +
      `${seta(variacao(fam['2023-11'], fam['2025-10']))}</div>`);
  }
  rows.push(`<div class="fx-sub">CAF: ${serie(c.caf)}</div>`);
  rows.push(`<div class="fx-sub">DAP: ${serie(c.dap)} <span class="fx-dim">(a DAP deixou de valer em 2025)</span></div>`);

  const r = c.renda ?? {};
  const pa = c.painel ?? {};
  rows.push(`<div class="fx-sub" style="margin-top:8px">Renda mediana por família · ${ref} x ${ant} (variação real, IPCA)</div>`);
  rows.push(linhaRenda('Renda total', r.rt, r.rt24, pa.rt, pa.rt24, pa.n));
  rows.push(linhaRenda('Renda por hectare', r.rha, r.rha24, pa.rha, pa.rha24, pa.n, '/ha'));
  rows.push('<div class="fx-sub">' + (r.ha && !c.area ? `Área mediana ${n(r.ha, 1)} ha · ` : '') +
    `Renda de fora do estabelecimento: ${c.fora_pct === null ? '—' : `${n(z(c.fora_pct), 1)}%`} da renda</div>`);
  if (pa.n < PEQUENA) rows.push(`<div class="fx-dim">Só ${n(z(pa.n))} famílias nas duas extrações: variação pouco confiável</div>`);

  rows.push(...principalHtml(c, meta, ativas), ...produtosHtml(c, ativas), ...posseHtml(c, ativas), ...areasResumoHtml(c, ativas));
  if (c.mo) {
    rows.push(`${sub('Mão de obra')}<div>Familiar <b>${Q.has('mo.familiar') ? 'quase todos os membros' : n(c.mo.familiar)}</b> pessoas · contratada <b>${c.mo.contratada === null ? '—' : n(c.mo.contratada)}</b> · ` +
      `${qn('mo.com_contratada', c.mo.com_contratada)} famílias (${qp('mo.com_contratada', c.mo.com_contratada, ativas)}) contratam</div>`);
  }

  const pr = c.pronaf ?? {};
  const pub = [
    ['assentados', 'assentados'], ['quilombolas', 'quilombolas'], ['indigenas', 'em terra indígena'],
    ['pncf', 'PNCF'], ['tradicionais', 'povos tradicionais'],
  ].filter(([k]) => tem(c.publico?.[k])).map(([k, rot]) => `${n(c.publico[k])} ${rot}`);
  const atv = [['pescadores', 'pescadores'], ['extrativistas', 'extrativistas'], ['aquicultores', 'aquicultores'],
    ['silvicultores', 'silvicultores']].filter(([k]) => tem(c.atividade?.[k])).map(([k, rot]) => `${n(c.atividade[k])} ${rot}`);
  rows.push(c.pronaf === null
    ? '<div class="fx-sub" style="margin-top:8px">Pronaf: — <span class="fx-dim">(suprimido: a subtração revelaria grupo pequeno)</span></div>'
    : `<div class="fx-sub" style="margin-top:8px">Pronaf: A <b>${n(z(pr.A))}</b> · B <b>${n(z(pr.B))}</b> · V <b>${n(z(pr.V))}</b></div>`);
  if (pub.length || atv.length) rows.push(`<div class="fx-sub">Público prioritário: ${[...pub, ...atv].join(' · ')}</div>`);
  if (c.publico === null || c.atividade === null) {
    rows.push('<div class="fx-dim">Parte do público prioritário suprimida: a subtração revelaria grupo pequeno.</div>');
  }
  rows.push(`<div class="fx-sub">Mulheres declarantes ${c.mulheres === null && !Q.has('mulheres') ? '<3 famílias' : qp('mulheres', c.mulheres, ativas)} · jovens 16-29 anos ${qn('jovens', z(c.jovens))} ` +
    `(${qp('jovens', c.jovens, c.membros)} dos membros) · idade mediana do declarante ${c.idade ? n(c.idade) : '—'}</div>`);
  rows.push(`<div class="fx-sub">Declarante até o 5º ano ou sem escolaridade ${qp('escol_baixa', c.escol_baixa, ativas)} · ` +
    `${c.posse ? '' : `não proprietários ${qp('nao_prop', c.nao_prop, ativas)} · `}aposentadoria/pensão ${qp('aposent', c.aposent, ativas)} · Bolsa Família ${qn('bolsa', z(c.bolsa))}</div>`);
  const idades = (c.idade_faixas ?? []).filter((x) => x.n > 0);
  if (idades.length) rows.push(sub('Idade do declarante (anos)'), barras(idades.map((x) => ({ label: x.f, n: x.n })), ativas, '#c084fc'));
  const escol = Object.entries(c.escolaridade ?? {}).filter(([, v]) => v);
  if (escol.length) rows.push(sub('Escolaridade do declarante'), barras(escol.map(([k, v]) => ({ label: k, n: v })), ativas, '#c084fc'));
  rows.push(`<div class="fx-sub">CAFs emitidas pelo IDR: ${qp('idr', c.idr, ativas)}</div>`);
  if (c.pj) {
    const tipos = Object.entries(c.pj.tipos).filter(([, v]) => v).map(([t, v]) => `${n(v)} ${esc(t.toLowerCase())}`);
    rows.push(`<div class="fx-sub">CAF jurídicas com sede aqui: <b>${c.pj.parcial && c.pj.total !== null ? 'pelo menos ' : ''}${n(c.pj.total)}</b>${tipos.length ? ` (${tipos.join(' · ')})` : ''} · ` +
      `famílias sócias de alguma: <b>${c.pj.quase?.includes('associadas') ? 'quase todas' : n(c.pj.associadas)}</b> (${c.pj.quase?.includes('associadas') ? 'quase todas' : pct(c.pj.associadas, ativas)})</div>`);
  }
  rows.push(`<div class="fx-dim">MDA · CAF PF, extração de ${data(meta.referencia)} x ${data(meta.anterior)} (acesso restrito) · ` +
    `medianas; ${ant} corrigido pelo IPCA (+${n((meta.ipca - 1) * 100, 1)}%) · famílias na camada Agricultura familiar (CAF)</div>`);
  return section('Agricultura familiar · CAF (MDA)', rows.filter(Boolean).join(''));
}

// ------------------------------------------------------------ família

const cpfFmt = (c) => (/^\d{11}$/.test(String(c)) ? String(c).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : esc(c));
const tel = (t) => {
  const d = String(t ?? '').replace(/\D/g, '');
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : esc(t);
};
const kv = (rotulo, valor) => (valor === null || valor === undefined || valor === '' ? ''
  : `<div><span class="fx-dim">${esc(rotulo)}:</span> ${valor}</div>`);

function membroHtml(m) {
  return '<div style="margin:6px 0;padding-left:8px;border-left:2px solid #334155">' +
    `<div><b>${esc(m.nome)}</b>${m.nome_social ? ` (${esc(m.nome_social)})` : ''} <span class="fx-dim">· ${esc(m.parentesco)}</span></div>` +
    kv('CPF', cpfFmt(m.cpf)) +
    kv('Nascimento', m.nascimento ? `${data(m.nascimento)} (${n(m.idade)} anos)` : '') +
    kv('Sexo · estado civil · etnia', [m.sexo, m.estado_civil, m.etnia].filter(Boolean).map(esc).join(' · ')) +
    kv('Escolaridade', esc(m.escolaridade)) +
    kv('Naturalidade', esc([m.naturalidade, m.nacionalidade].filter(Boolean).join(' · '))) +
    kv('Mãe', esc(m.mae)) +
    kv('Documento', esc(m.documento)) +
    kv('Telefone', m.telefone ? `${tel(m.telefone)} <span class="fx-dim">${esc(m.tipo_telefone)}</span>` : '') +
    kv('E-mail', esc(m.email)) +
    kv('Trabalha na UFPA', m.trabalha_ufpa ? 'sim' : 'não') +
    '</div>';
}

function areaHtml(a) {
  return '<div style="margin:6px 0;padding-left:8px;border-left:2px solid #334155">' +
    `<div><b>${n(a.area, 2)} ${esc(a.unidade)}</b> · ${esc(a.tipo)} · ${esc(a.dominio)}` +
    `${a.principal ? ' <span class="fx-dim">(imóvel principal)</span>' : ''}</div>` +
    kv('Município · localização', esc([a.municipio, a.localizacao].filter(Boolean).join(' · '))) +
    kv('Responsável', a.responsavel ? `${esc(a.responsavel)} · ${cpfFmt(a.cpf)}` : '') +
    kv('Coordenada declarada', a.lat !== null ? `${a.lat}, ${a.lon}` : '') +
    '</div>';
}

function producaoHtml(lista, titulo) {
  if (!lista.length) return '';
  const linhas = lista.map((p) => {
    const est = p.estimada !== p.auferida ? ` <span class="fx-dim">(estimada ${brl(p.estimada)})</span>` : '';
    return `<div>${esc(p.produto)} <span class="fx-dim">· ${esc(p.tipo)}</span>: <b>${brl(p.auferida)}</b>${est}</div>`;
  });
  return `<div class="fx-sub" style="margin-top:6px">${esc(titulo)}</div>${linhas.join('')}`;
}

/**
 * Texto do vínculo com o CAR para o painel: imóvel destacado, nenhum imóvel
 * ou a dica de ligar a camada. `car` = {ligado, imovel} (imovel de carImovelEm).
 */
export function carHtml(car, areaCaf) {
  if (!car?.ligado) return '<div class="fx-dim">Ligue a camada CAR para destacar o imóvel que contém o ponto</div>';
  if (!car.imovel) return '<div class="fx-warn">Nenhum imóvel do CAR contém o ponto da família</div>';
  const { ha, classe } = car.imovel;
  const dif = areaCaf > 0 ? ` · CAF declara ${n(areaCaf, 1)} ha (${seta(variacao(areaCaf, ha)) || '='} no CAR)` : '';
  return `<div>Imóvel do CAR destacado no mapa: ~<b>${n(ha, 1)} ha</b> · ${classe ? `${esc(classe)} módulos fiscais` : 'classe não informada'}${dif}</div>` +
    '<div class="fx-dim">Divisa generalizada do SICAR; o menor imóvel que contém o ponto</div>';
}

/** Histórico de atendimentos do banco do SISATER (prontuario().atendimentosDatados). */
function atendimentosHtml(a) {
  const rows = [`<div>Atendimentos individuais: <b>${n(a.n ?? 0)}</b>` +
    (a.n ? ` <span class="fx-dim">· de ${data(a.primeiro)} a ${data(a.ultimo)} · ${n(a.horas ?? 0, 1)} h</span>` : '') + '</div>'];
  const anos = Object.entries(a.porAno ?? {}).sort(([x], [y]) => x.localeCompare(y)).slice(-5);
  if (anos.length) rows.push(`<div class="fx-dim">${anos.map(([ano, k]) => `${esc(ano)} <b>${n(k)}</b>`).join(' · ')}</div>`);
  if (a.ultimos?.length) {
    rows.push(`<div class="fx-sub" style="margin-top:6px">Últimos atendimentos</div>` + a.ultimos.map((u) =>
      `<div>${data(u.data)} · ${esc(u.metodo)}: <b>${esc(u.acao)}</b> <span class="fx-dim">· ${esc(u.programa || u.atividade)} · ${esc(u.tecnico)}</span></div>`).join(''));
  }
  if (a.nEventos) rows.push(`<div style="margin-top:6px">Eventos coletivos: <b>${n(a.nEventos)}</b> <span class="fx-dim">· último em ${data(a.ultimoEvento)}</span></div>`);
  return rows.join('');
}

/**
 * Prontuário de atendimento do produtor no GETEC (getecFichaProdutor.prontuario).
 * `p` = entrada por CAF, ou null (sem vínculo no GETEC). Programas e técnicos
 * vêm dos vínculos de grupo do ano; `atendimentosDatados` (nº histórico,
 * últimos atendimentos, eventos) vem do banco do SISATER, por município.
 */
export function secaoProntuario(p) {
  if (!p) return null;
  const rows = [];
  const at = p.atendimentosDatados;
  if (at) rows.push(atendimentosHtml(at));
  const nv = p.nVinculos ?? 0;
  rows.push(`<div${at ? ' style="margin-top:6px"' : ''}>Vínculos de grupo: <b>${n(nv)}</b> grupo${nv === 1 ? '' : 's'} no ano</div>`);
  if (p.programas?.length) {
    rows.push(`<div class="fx-sub" style="margin-top:6px">Programas</div>` +
      p.programas.map((pr) => `<div>${esc(pr)}</div>`).join(''));
  }
  if (p.tecnicos?.length) {
    rows.push(`<div class="fx-sub" style="margin-top:6px">Técnicos (${p.tecnicos.length})</div>` +
      p.tecnicos.map((t) => `<div>${esc(t.nome)}</div>`).join(''));
  }
  if (p.grupos?.length) {
    rows.push(`<div class="fx-sub" style="margin-top:6px">Grupos</div>` +
      p.grupos.map((g) => `<div>${esc(g.nome)} <span class="fx-dim">· ${esc(g.projeto)} · ${esc(g.tecnicoNome)}</span></div>`).join(''));
  }
  rows.push('<div class="fx-dim" style="margin-top:6px">IDR GETEC (SISATER) · programas e técnicos dos vínculos de grupo do ano' +
    (at ? `; atendimentos da família (membros casados por CPF, visita repetida conta uma vez), base de ${data(at.periodo?.ate)}`
      : p.historicoIndisponivel ? '; histórico de atendimentos indisponível agora' : '; sem atendimento individual registrado') +
    '.</div>');
  return section('Prontuário de atendimento · GETEC', rows.join(''));
}

/** Cadastro completo de uma família (painel do clique). */
export function familiaHtml(f, { car = null, grupos = [], grupo = null, pjs = [], fontes = [], tiposFonte = [], prontuario = null } = {}) {
  const out = [];
  if (f.alertas?.length) out.push(section('Conferir', f.alertas.map((a) => `<div class="fx-warn">${esc(a)}</div>`).join('')));
  const pront = secaoProntuario(prontuario);
  if (pront) out.push(pront);

  const r = f.renda ?? {};
  const r24 = f.renda_2024;
  const cor = grupo !== null ? CAF_CORES[grupo] : null;
  out.push(section('Renda e produção',
    (cor ? `<div><span style="color:${cor}">●</span> ${esc(grupos[grupo] ?? '')}</div>` : '') +
    `<div>Renda total: <b>${brl(r.total)}</b> <span class="fx-dim">· dentro ${brl(r.dentro)} · fora ${brl(r.fora)}</span></div>` +
    `<div>Área total: <b>${n(r.ha ?? 0, 2)} ha</b> · renda/ha <b>${r.por_ha !== null ? brl(r.por_ha) : '—'}</b></div>` +
    (r24 ? `<div class="fx-sub">Declarado em jul/24: ${brl(r24.total)} total, ${n(r24.ha, 2)} ha ${seta(variacao(r24.total, r.total))} <span class="fx-dim">(nominal)</span></div>` : '') +
    producaoHtml(f.producao.filter((p) => p.dentro), 'Dentro do estabelecimento') +
    producaoHtml(f.producao.filter((p) => !p.dentro), 'Fora do estabelecimento')));

  if (pjs.length) {
    out.push(section(`Sócia de CAF jurídica (${pjs.length})`, pjs.map((p) =>
      `<div><b>${esc(p.fantasia || p.razao)}</b> <span class="fx-dim">· ${esc(p.tipo)} · ${esc(p.endereco?.municipio)}</span></div>`).join('') +
      '<div class="fx-dim">Ligue a camada CAF jurídicas e clique na entidade para ver os demais sócios</div>'));
  }
  if (fontes.length) {
    out.push(section(`Fonte protegida pelo IDR (${fontes.length})`, fontes.map(([, , , comunidade, , t, ano, mes]) =>
      `<div>${esc(tiposFonte[t] ?? '')} ${esc([mes, ano].filter(Boolean).join(' '))}${comunidade ? ` <span class="fx-dim">· ${esc(comunidade)}</span>` : ''}</div>`).join('') +
      '<div class="fx-dim">Solo-cimento para captação · camada Fontes protegidas</div>'));
  }
  out.push(section(`Membros da família (${f.membros.length})`, f.membros.map(membroHtml).join('')));

  const e = f.endereco;
  out.push(section('Cadastro',
    kv('Situação', esc(f.situacao)) +
    kv('Enquadramento Pronaf', esc((f.pronaf ?? []).join(', ') || '—')) +
    kv('Criação · atualização · validade', `${data(f.criacao)} · ${data(f.atualizacao)} · <b>${data(f.validade)}</b>`) +
    kv('Emissor', esc(f.emissor)) +
    kv('Cadastrado por', esc(f.cadastrador)) +
    kv('Caracterização', esc([f.caracterizacao, f.terreno].filter(Boolean).join(' · '))) +
    kv('Mão de obra', `${n(f.mo_familiar ?? 0)} familiar · ${n(f.mo_contratada ?? 0)} contratada`) +
    (e ? kv('Endereço', esc([e.logradouro, e.numero && e.numero !== '0' ? e.numero : '', e.complemento, e.referencia, e.municipio, e.cep]
      .filter(Boolean).join(', '))) : '')));

  const loc = f.local ?? {};
  const situacao = { ok: 'no município declarado', corrigida: `corrigida (${esc(loc.conserto)})`,
    fora_municipio: 'fora do município declarado', sem_local: 'inválida' }[loc.status] ?? '';
  out.push(section(`Áreas (${f.areas.length}) e localização`,
    f.areas.map(areaHtml).join('') +
    kv('Ponto no mapa', loc.lat !== null && loc.lat !== undefined ? `${loc.lat}, ${loc.lon} · ${situacao}` : situacao) +
    carHtml(car, r.ha)));
  return out.join('');
}

// ------------------------------------------------------------ CAF jurídica

const cnpjFmt = (c) => (/^\d{14}$/.test(String(c))
  ? String(c).replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : esc(c));
const PRECISAO = {
  rua: 'endereço (rua)', cep: 'CEP', assentamento: 'assentamento do INCRA citado no endereço',
  sede: 'aproximada, sede urbana do município', municipio: 'aproximada, município da sede',
};
const MAX_LISTA = 300;

/**
 * Painel de uma CAF jurídica. `nomes`: nr_caf PF -> nome do declarante
 * (caf-pontos); `filiadas`: PJs filiadas (centrais).
 */
export function pjHtml(p, { nomes = new Map(), filiadas = [] } = {}) {
  const out = [];
  const e = p.endereco ?? {};
  const r = p.responsavel;
  out.push(section('Entidade',
    kv('Tipo', esc(p.tipo)) +
    kv('CNPJ', cnpjFmt(p.cnpj)) +
    kv('Razão social', esc(p.razao)) +
    kv('Constituição · inscrição · validade', `${data(p.constituicao)} · ${data(p.inscricao)} · <b>${data(p.validade)}</b>`) +
    kv('Emissor', esc(p.emissor)) +
    kv('Cadastrado por', esc(p.cadastrador)) +
    kv('Responsável', r ? `${esc(r.nome)} · ${cpfFmt(r.cpf)}${r.nome_t ? ` · técnico ${esc(r.nome_t)}` : ''}` : '') +
    p.contatos.map((c) => kv('Contato', [esc(c.email), c.telefone ? tel(c.telefone) : ''].filter(Boolean).join(' · '))).join('') +
    kv('Endereço', esc([e.logradouro, e.numero && e.numero !== '0' ? e.numero : '', e.complemento, e.municipio, e.cep]
      .filter(Boolean).join(', '))) +
    kv('Localização', esc(PRECISAO[p.precisao] ?? p.precisao))));

  const sem = p.socios_sem_caf.length;
  const falhas = Object.entries(p.falhas ?? {}).map(([erro, k]) => `<div class="fx-warn">${n(k)} · ${esc(erro)}</div>`).join('');
  out.push(section('Sócios',
    `<div>Famílias sócias com CAF PF: <b>${n(p.familias.length)}</b> · no mapa <b>${n(p.familias_no_mapa)}</b> ` +
    '<span class="fx-dim">(destacadas com linhas até a entidade)</span></div>' +
    (sem ? `<div class="fx-sub">Sócios pessoa física sem CAF PF localizada: ${n(sem)}</div>` : '') +
    (falhas ? `<div class="fx-sub" style="margin-top:6px">Recusados pelo MDA</div>${falhas}` : '')));

  if (filiadas.length) {
    out.push(section(`Entidades filiadas (${filiadas.length})`, filiadas.map((f) =>
      `<div>${esc(f.fantasia || f.razao)} <span class="fx-dim">· ${esc(f.tipo)} · ${esc(f.endereco?.municipio)} · ${n(f.familias.length)} famílias</span></div>`).join('')));
  }
  const lista = p.familias.slice(0, MAX_LISTA).map((k) => `<div>${esc(nomes.get(k) || '(sem ponto no mapa)')} <span class="fx-dim">· CAF ${esc(k)}</span></div>`);
  const resto = p.familias.length - lista.length;
  out.push(section('Famílias sócias', lista.join('') +
    (resto > 0 ? `<div class="fx-dim">… e mais ${n(resto)}</div>` : '') +
    (sem ? `<div class="fx-sub" style="margin-top:6px">Sem CAF PF</div>${p.socios_sem_caf.slice(0, MAX_LISTA).map((s) => `<div>${esc(s)}</div>`).join('')}` : '')));
  return out.join('');
}
