// src/datageoFichaIpardes.js
//
// Seções da ficha com os indicadores do IPARDES (BDEweb, src/data/ipardes.js).
// Cada builder recebe {ipd} ({n, m, pos, regionalizacoes}) e devolve HTML ou
// null. datageoFicha.js espalha IPARDES_SECTIONS no SECTIONS dele; os grupos
// ficam em fichaGrupos.js. Na ficha regional (n > 1) só aparecem as somas;
// os índices (IPDM, IDH-M, IDEB, taxas) são do município.
// Citação pedida pelo IPARDES: "Extraído da BDEweb/IPARDES".

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtN = (v, casas = 0) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const fmtBRL = (reais) => {
  if (Math.abs(reais) >= 1e9) return `R$ ${fmtN(reais / 1e9, 2)} bi`;
  if (Math.abs(reais) >= 1e6) return `R$ ${fmtN(reais / 1e6, 1)} mi`;
  return `R$ ${fmtN(Math.round(reais))}`;
};
const pctDe = (parte, total) => (total > 0 ? `${fmtN((parte / total) * 100, 1)}%` : '—');
const ok = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
const COR = '#a78bfa';

const section = (titulo, corpo) => `<section class="fx-section"><h3>${esc(titulo)}</h3>${corpo}</section>`;
const rodape = (txt) => `<div class="fx-dim">${txt} · extraído da BDEweb/IPARDES</div>`;
const soma = (ipd) => (ipd.n > 1 ? ` · soma de ${fmtN(ipd.n)} municípios` : '');

/** "12º de 399 no PR" (posição do município no indicador). */
const posicao = (ipd, chave) => {
  const p = ipd?.pos?.[chave];
  return p ? ` <span class="fx-dim">· ${fmtN(p.pos)}º de ${fmtN(p.n)} no PR</span>` : '';
};

// Rótulo curto (a coluna da barra tem ~118 px); o nome completo fica no title.
const CURTOS = [
  [/^Administração Pública/, "Adm. pública"], [/^Agricultura, Pecuária/, "Agropecuária"], [/^Comércio; Reparação/, "Comércio"],
  [/^Indústrias de Transformação/, "Indústria transf."], [/^Indústrias Extrativas/, "Ind. extrativa"], [/^Outras Atividades de Serviços/, "Outros serviços"],
  [/^Atividades Administrativas/, "Serv. administrativos"], [/^Transporte, Armazenagem/, "Transporte"], [/^Atividades Profissionais/, "Serv. profissionais"],
  [/^Alojamento e Alimentação/, "Alojam. e alimentação"], [/^Informação e Comunicação/, "Informação"], [/^Saúde Humana/, "Saúde"],
  [/^Atividades Financeiras/, "Financeiro"], [/^Água, Esgoto/, "Água e resíduos"], [/^Atividades Imobiliárias/, "Imobiliário"],
  [/^Eletricidade e Gás/, "Eletricidade e gás"], [/^Artes, Cultura/, "Cultura e esporte"], [/^Serviços Domésticos/, "Serv. domésticos"],
  [/^Organismos Internacionais/, "Org. internacionais"], [/^Comércio e serviços$/, "Serviços"], [/^Administração pública$/, "Adm. pública"],
  [/^Renda, emprego/, "Renda e emprego"],
];
export const curto = (nome) => CURTOS.find(([re]) => re.test(nome))?.[1] ?? nome;

/** Barras horizontais ([rótulo, valor, texto]) na escala do maior (ou de `teto`). */
function barras(linhas, { cor = COR, teto = null } = {}) {
  const maior = teto ?? Math.max(...linhas.map((l) => l[1]), 0);
  return linhas.map(([rot, val, txt]) => (
    `<div class="fx-bar-row"><span class="fx-bar-label fx-bar-label-wide" title="${esc(rot)}">${esc(curto(rot))}</span>` +
      `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${maior > 0 ? Math.max(0, Math.min(100, Math.round((val / maior) * 100))) : 0}%;background:${cor}"></span></span>` +
      `<span class="fx-bar-val fx-bar-val-wide">${esc(txt)}</span></div>`
  )).join('');
}

export const IPARDES_SECTIONS = {
  /** IPDM: índice geral e as três dimensões (0 a 1). */
  ipardesIpdm({ ipd }) {
    const x = ipd?.n === 1 ? ipd.m.ipdm : null;
    if (!x?.geral) return null;
    const dims = [['Renda, emprego e produção agro', x.renda], ['Educação', x.educacao], ['Saúde', x.saude]]
      .filter(([, v]) => ok(v)).map(([r, v]) => [r, v, fmtN(v, 3)]);
    return section('Desempenho municipal (IPDM) · IPARDES',
      `<div>IPDM ${esc(x.ano)}: <b>${fmtN(x.geral, 3)}</b>${posicao(ipd, 'ipdm')}</div>` +
      barras(dims, { teto: 1 }) +
      rodape('Índice de 0 a 1; quanto maior, melhor'));
  },

  /** PIB a preços correntes, per capita e a composição do VAB. */
  ipardesPib({ ipd }) {
    const x = ipd?.m?.pib;
    if (!x?.total) return null;
    const rows = [`<div>PIB ${esc(x.ano)}: <b>${fmtBRL(x.total * 1000)}</b>` +
      (ipd.n === 1 && x.pc ? ` · <b>${fmtBRL(x.pc)}</b> por habitante${posicao(ipd, 'pibPc')}` : '') + '</div>'];
    const setores = [['Agropecuária', x.agro], ['Indústria', x.industria], ['Comércio e serviços', x.servicos], ['Administração pública', x.adm]]
      .filter(([, v]) => ok(v) && v > 0);
    const vab = setores.reduce((s, [, v]) => s + v, 0);
    if (setores.length && vab > 0) {
      rows.push(`<div class="fx-sub">Valor adicionado por setor (${esc(x.anoVab)})</div>`);
      rows.push(barras(setores.map(([r, v]) => [r, v, pctDe(v, vab)]), { teto: vab }));
    }
    rows.push(rodape(`R$ correntes${soma(ipd)}`));
    return section('PIB municipal · IBGE/IPARDES', rows.join(''));
  },

  /** Empregos formais (RAIS) por seção da CNAE e remuneração média. */
  ipardesEmprego({ ipd }) {
    const x = ipd?.m?.emprego;
    if (!x?.total) return null;
    const rows = [`<div>Empregos formais ${esc(x.ano)}: <b>${fmtN(x.total)}</b>` +
      (ipd.n === 1 && x.por1000 ? ` <span class="fx-dim">(${fmtN(x.por1000, 1)} por mil habitantes)</span>${posicao(ipd, 'emprego')}` : '') + '</div>'];
    if (ok(x.agro)) rows.push(`<div class="fx-sub">Na agropecuária: <b>${fmtN(x.agro)}</b> (${pctDe(x.agro, x.total)})</div>`);
    if (x.remMedia) {
      rows.push(`<div>Remuneração média: <b>${fmtBRL(x.remMedia)}</b>` +
        (x.remAgro ? ` <span class="fx-dim">· na agropecuária ${fmtBRL(x.remAgro)}</span>` : '') + '</div>');
    }
    if (x.secoes?.length) {
      rows.push('<div class="fx-sub">Setores que mais empregam</div>');
      rows.push(barras(x.secoes.map(([n, v]) => [n, v, fmtN(v)])));
    }
    rows.push(rodape(`RAIS${ipd.n > 1 ? ' · setores somados entre os 5 maiores de cada município' : ''}${soma(ipd)}`));
    return section('Emprego formal (RAIS) · IPARDES', rows.join(''));
  },

  /** Receitas e despesas da prefeitura, FPM e indicadores de esforço fiscal. */
  ipardesFinancas({ ipd }) {
    const x = ipd?.m?.financas;
    if (!x?.receita) return null;
    const rows = [`<div>Receita ${esc(x.ano)}: <b>${fmtBRL(x.receita)}</b>` +
      (ipd.n === 1 && x.receitaPc ? ` <span class="fx-dim">(${fmtBRL(x.receitaPc)} por habitante)</span>${posicao(ipd, 'receitaPc')}` : '') + '</div>'];
    if (x.despesa) {
      const saldo = x.receita - x.despesa;
      rows.push(`<div>Despesa: <b>${fmtBRL(x.despesa)}</b> <span class="${saldo >= 0 ? 'fx-up' : 'fx-down'}">` +
        `(${saldo >= 0 ? 'superávit' : 'déficit'} de ${fmtBRL(Math.abs(saldo))})</span></div>`);
    }
    const partes = [
      x.tributaria ? `receita própria (tributária) ${pctDe(x.tributaria, x.receita)} da receita` : '',
      x.fpm ? `FPM ${x.anoFpm ?? ''} ${fmtBRL(x.fpm)} (${pctDe(x.fpm, x.receita)})` : '',
    ].filter(Boolean);
    if (partes.length) rows.push(`<div class="fx-sub">${partes.join(' · ')}</div>`);
    if (x.despesa && (x.pessoal || x.investimentos)) {
      rows.push(barras([['Pessoal e encargos', x.pessoal], ['Investimentos', x.investimentos]]
        .filter(([, v]) => ok(v)).map(([r, v]) => [r, v, pctDe(v, x.despesa)]), { teto: x.despesa }));
    }
    rows.push(rodape(`Valores do ano em R$${soma(ipd)}`));
    return section('Finanças municipais · IPARDES', rows.join(''));
  },

  /** IDH-M (Censo 2010), dimensões, esperança de vida e pobreza. */
  ipardesIdhm({ ipd }) {
    const x = ipd?.n === 1 ? ipd.m.idhm : null;
    if (!x?.geral) return null;
    const dims = [['Renda', x.renda], ['Longevidade', x.longevidade], ['Educação', x.educacao]]
      .filter(([, v]) => ok(v)).map(([r, v]) => [r, v, fmtN(v, 3)]);
    const extra = [
      x.esperancaVida ? `esperança de vida ${fmtN(x.esperancaVida, 1)} anos` : '',
      ok(x.pobreza) ? `taxa de pobreza ${fmtN(x.pobreza, 1)}%` : '',
    ].filter(Boolean).join(' · ');
    return section('Desenvolvimento humano (IDH-M) · IPARDES',
      `<div>IDH-M ${esc(x.ano)}: <b>${fmtN(x.geral, 3)}</b>${posicao(ipd, 'idhm')}</div>` +
      barras(dims, { teto: 1 }) + (extra ? `<div class="fx-sub">${extra}</div>` : '') +
      rodape('Atlas do Desenvolvimento Humano, Censo 2010 (o último com IDH-M municipal)'));
  },

  /** Mortalidade (taxas do município). */
  ipardesSaude({ ipd }) {
    const x = ipd?.n === 1 ? ipd.m.saude : null;
    if (!x || (!ok(x.mortInfantil) && !ok(x.mortGeral))) return null;
    const rows = [];
    if (ok(x.mortInfantil)) {
      rows.push(`<div>Mortalidade infantil ${esc(x.anoInfantil ?? x.ano)}: <b>${fmtN(x.mortInfantil, 1)}</b> por mil nascidos vivos` +
        `${posicao(ipd, 'mortInfantil')}</div>`);
    }
    if (ok(x.mort5)) rows.push(`<div class="fx-sub">Menores de 5 anos: <b>${fmtN(x.mort5, 1)}</b> por mil nascidos vivos</div>`);
    if (ok(x.mortGeral)) rows.push(`<div class="fx-sub">Mortalidade geral: <b>${fmtN(x.mortGeral, 2)}</b> por mil habitantes</div>`);
    rows.push(rodape('Posição: 1º = menor mortalidade infantil; municípios pequenos oscilam muito de um ano para outro'));
    return section('Saúde: mortalidade · IPARDES', rows.join(''));
  },

  /** IDEB da rede pública, alfabetização e abandono. */
  ipardesEducacao({ ipd }) {
    const x = ipd?.n === 1 ? ipd.m.educacao : null;
    if (!x) return null;
    const rows = [];
    const ideb = [['Anos iniciais', x.idebAI], ['Anos finais', x.idebAF], ['Ensino médio', x.idebEM]].filter(([, p]) => p);
    if (ideb.length) {
      rows.push(`<div class="fx-sub">IDEB da rede pública${posicao(ipd, 'idebAI')}</div>`);
      rows.push(barras(ideb.map(([r, [ano, v]]) => [r, v, `${fmtN(v, 1)} (${ano})`]), { teto: 10 }));
    }
    if (x.alfab) rows.push(`<div>Alfabetização (15 anos ou mais, ${esc(x.alfab[0])}): <b>${fmtN(x.alfab[1], 1)}%</b></div>`);
    const aband = [x.abandEF ? `fundamental ${fmtN(x.abandEF[1], 1)}%` : '', x.abandEM ? `médio ${fmtN(x.abandEM[1], 1)}%` : ''].filter(Boolean);
    if (aband.length) rows.push(`<div class="fx-sub">Abandono escolar (${esc((x.abandEF ?? x.abandEM)[0])}): ${aband.join(' · ')}</div>`);
    if (!rows.length) return null;
    rows.push(rodape('IDEB de 0 a 10; a posição compara os anos iniciais'));
    return section('Educação · IPARDES', rows.join(''));
  },

  /** Unidades atendidas por água e esgoto. */
  ipardesSaneamento({ ipd }) {
    const x = ipd?.m?.saneamento;
    if (!x?.agua) return null;
    return section('Saneamento · IPARDES',
      `<div>Unidades atendidas ${esc(x.ano)}: água <b>${fmtN(x.agua)}</b> · esgoto <b>${fmtN(x.esgoto ?? 0)}</b></div>` +
      barras([['Esgoto / água', x.esgotoSobreAgua ?? 0, `${fmtN(x.esgotoSobreAgua ?? 0, 1)}%`]], { teto: 100, cor: '#38bdf8' }) +
      rodape(`Unidades com rede de esgoto para cada 100 com água encanada${soma(ipd)}`));
  },

  /** Produção agrícola (valor e área colhida por cultura), rebanho e Censo Agro. */
  ipardesAgro({ ipd }) {
    const x = ipd?.m?.agro;
    if (!x) return null;
    const rows = [];
    if (x.valor) {
      rows.push(`<div>Produção agrícola ${esc(x.ano)}: <b>${fmtBRL(x.valor * 1000)}</b>` +
        (x.area ? ` <span class="fx-dim">em ${fmtN(x.area)} ha colhidos</span>` : '') + `${posicao(ipd, 'agroValor')}</div>`);
    }
    if (x.culturas?.length) {
      rows.push(barras(x.culturas.map(([n, val, area]) => [n.replace(/ \(em (grão|caroço|casca)\)/, ''), val, `${fmtBRL(val * 1000)}${area ? ` · ${fmtN(area)} ha` : ''}`]), { cor: '#4ade80' }));
    }
    const reb = [['bovinos', x.bovinos], ['vacas ordenhadas', x.vacasOrdenhadas], ['suínos', x.suinos], ['galináceos', x.galinaceos], ['ovinos', x.ovinos]]
      .filter(([, v]) => ok(v) && v > 0).map(([r, v]) => `${fmtN(v)} ${r}`);
    if (reb.length) rows.push(`<div class="fx-sub">Rebanho ${esc(x.anoRebanho)}: ${reb.join(' · ')}</div>`);
    if (x.estab) rows.push(`<div class="fx-sub">Censo Agro ${esc(x.anoEstab)}: <b>${fmtN(x.estab)}</b> estabelecimentos em ${fmtN(x.estabHa ?? 0)} ha</div>`);
    if (!rows.length) return null;
    rows.push(rodape(`Produção agrícola municipal e pecuária${ipd.n > 1 ? ' · culturas somadas entre as 6 maiores de cada município' : ''}${soma(ipd)}`));
    return section('Produção agrícola e rebanho · IPARDES', rows.join(''));
  },

  /** Projeção populacional 2025-2050 do IPARDES. */
  ipardesProjecao({ ipd }) {
    const x = ipd?.m?.projecao;
    const anos = Object.keys(x ?? {}).sort();
    if (anos.length < 2) return null;
    const ini = x[anos[0]];
    const fim = x[anos[anos.length - 1]];
    const dif = ini > 0 ? ((fim - ini) / ini) * 100 : 0;
    return section('Projeção populacional · IPARDES',
      `<div>${esc(anos[0])}: <b>${fmtN(ini)}</b> → ${esc(anos[anos.length - 1])}: <b>${fmtN(fim)}</b> ` +
      `<b class="${dif >= 0 ? 'fx-up' : 'fx-down'}">(${dif >= 0 ? '+' : ''}${fmtN(dif, 1)}%)</b></div>` +
      barras(anos.map((a) => [a, x[a], fmtN(x[a])]), { cor: '#94a3b8' }) +
      rodape(`Projeção do IPARDES${soma(ipd)}`));
  },

  /** As 12 regionalizações oficiais do município. */
  ipardesRegioes({ ipd }) {
    const r = ipd?.n === 1 ? ipd.m.regioes : null;
    if (!r) return null;
    const rot = ipd.regionalizacoes ?? {};
    const linhas = Object.entries(r).filter(([k, nome]) => rot[k] && !/^Demais Munic/i.test(nome))
      .map(([k, nome]) => `<div><span class="fx-dim">${esc(rot[k])}:</span> ${esc(nome)}</div>`);
    return linhas.length ? section('Regionalizações oficiais · IPARDES', linhas.join('') + rodape('Caracterização do território')) : null;
  },
};
