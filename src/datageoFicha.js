// src/datageoFicha.js
//
// Ficha municipal detalhada — abre ao CLICAR num municipio (camada
// datageo-municipios) e consolida tudo que o ecossistema DataGeo tem sobre
// ele: risco IRTC por dominio, economia SEAB (VBP 24-25 + top-3 cadeias),
// dengue (serie + projecao do etl-dengue), focos, clima local, hidro,
// CEMADEN, qualidade do ar, anomalias, incidentes e mencoes no noticiario.
//
// Os builders se agrupam em blocos recolhiveis (fichaGrupos.js), na ordem de
// leitura do secretario; builder novo = entrada aqui + nome num grupo de la.
// O titulo de cada secao tambem recolhe o conteudo (escolha salva por builder).
//
// EXTENSIVEL POR DESENHO: cada bloco e um builder em SECTIONS que recebe
// {ficha, info, climaHist} e devolve HTML (ou null para omitir a secao).
// Integrar uma base nova = uma chave nova em fetchMunicipioFicha (datageoClient)
// + um builder aqui. Nada mais. Base ESTATICA (JSON em public/data, como o
// clima historico BR-DWGD ou a estrutura fundiaria do CAR) entra no
// Promise.all de openFicha.

import { fetchMunicipioFicha } from './data/datageoClient.js';
import { getClimaMunicipio } from './data/climaHistorico.js';
import { getCarAgregado, getCarMunicipio } from './data/carMunicipios.js';
import { getIndicadores, loadIndicadores } from './data/indicadoresMunicipais.js';
import { posicaoVbp } from './data/vbpPosicao.js';
import { getModulosFiscais } from './data/modulosFiscais.js';
import { getProtecaoSocial } from './data/protecaoSocial.js';
import { getGetec } from './data/getecAcomp.js';
import { mesAno } from './data/cadunicoRural.js';
import { getExtensionistas } from './data/servidoresIdr.js';
import { getSusaf } from './data/susaf.js';
import { semPrivado } from './data/acessoExterno.js';
import { temSessao } from './data/datageoAuth.js';
import { gerenteDaRegional, getGerentes } from './data/gerentesIdr.js';
import { linhasCabecalho } from './fichaCabecalho.js';
import { getChefiasOrgaos, getUnidadesIdr } from './data/chefiasOrgaos.js';
import { getOutorgasMunicipios } from './maplibre/layers/outorgas.js';
import { getLicencasMunicipios } from './maplibre/layers/licenciamento.js';
import { getCaf, periodo } from './data/cafFamilias.js';
import { getExploracoesMunicipios } from './maplibre/layers/defesaAgropecuaria.js';
import { getUrsGetec } from './data/programasIdr.js';
import { getecCor } from './data/programasIdrEstilos.js';
import { ATIVIDADES_CORES, ATIVIDADES_CURTO, EXPLORACOES_CORES } from './data/defesaAgropecuariaEstilos.js';
import { getFontes } from './data/fontesProtegidas.js';
import { getColetores } from './data/coletoresEsporos.js';
import { secaoCaf } from './datageoCaf.js';
import { getAspectosFisicos } from './data/aspectosFisicos.js';
import { getOttobacias } from './data/ottobacias.js';
import { FORMAS, getVigiagua } from './data/vigiagua.js';
import { getQueimadasInpe } from './data/queimadasInpe.js';
import { aberto, agruparSecoes, secaoRecolhivel } from './fichaGrupos.js';
import { registrar } from './data/acessoLog.js';
import { getIpardes } from './data/ipardes.js';
import { IPARDES_SECTIONS } from './datageoFichaIpardes.js';
import { getCamaras, prefeitosPorPartido, getSecretarios } from './data/politicaMunicipal.js';
import { getVbpSerie } from './data/vbpSerie.js';
import { getResumosCamadas, somarPopulacao } from './data/resumosCamadas.js';
import { getCoberturaRelevo } from './data/coberturaRelevo.js';
import { ligarLargura, ligarDistribuicao } from './fichaLargura.js';

const esc = (t) =>
  String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const fmtBRL = (reais) => {
  if (reais >= 1e9) return `R$ ${(reais / 1e9).toFixed(2).replace('.', ',')} bi`;
  if (reais >= 1e6) return `R$ ${(reais / 1e6).toFixed(1).replace('.', ',')} mi`;
  return `R$ ${Math.round(reais).toLocaleString('pt-BR')}`;
};

const RISK_COLORS = {
  baixo: '#22c55e', medio: '#eab308', ['médio']: '#eab308',
  alto: '#f97316', critico: '#ef4444', ['crítico']: '#ef4444',
};

function bar(label, value, color, temDado = true) {
  if (temDado === false) {
    return (
      `<div class="fx-bar-row"><span class="fx-bar-label">${esc(label)}</span>` +
      '<span class="fx-dim">sem dado</span></div>'
    );
  }
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    `<div class="fx-bar-row"><span class="fx-bar-label">${esc(label)}</span>` +
    `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${pct}%;background:${color}"></span></span>` +
    `<span class="fx-bar-val">${pct.toFixed(0)}</span></div>`
  );
}

function section(title, bodyHtml) {
  return `<section class="fx-section"><h3>${esc(title)}</h3>${bodyHtml}</section>`;
}

// --- builders (um por secao; retornar null omite) --------------------------

// Célula suprimida da cópia do externo (contagem 1-2, resumosExternos.js) chega como null.
const SUPRIMIDA = '<3';
const fmtN = (v, casas = 0) => (v === null && semPrivado() ? SUPRIMIDA : Number(v).toLocaleString('pt-BR', {
  minimumFractionDigits: casas, maximumFractionDigits: casas,
}));
const fmtPct = (parte, total) => (parte !== null && total > 0 ? `${fmtN((parte / total) * 100, 1)}%` : '—');

/** Barras por classe ([{label, curto, color, n}]) das seções do IAT. */
function barrasClasse(linhas) {
  const maior = Math.max(...linhas.map((l) => l.n));
  return linhas.map((l) => (
    `<div class="fx-bar-row"><span class="fx-bar-label fx-bar-label-wide" title="${esc(l.label)}">${esc(l.curto)}</span>` +
      `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${Math.round((l.n / maior) * 100)}%;background:${l.color}"></span></span>` +
      `<span class="fx-bar-val fx-bar-val-wide">${fmtN(l.n)}</span></div>`
  )).join('');
}

/**
 * Barras verticais mínimas do VBP ano a ano (R$ correntes); o último ano em
 * destaque, o valor de cada ano no title. Escala a partir de zero.
 */
function barrasSerieVbp({ anos, valores }) {
  const maior = Math.max(...valores, 1);
  const ultimo = anos.length - 1;
  const cols = anos.map((ano, i) => {
    const h = Math.max(2, Math.round((valores[i] / maior) * 100));
    return `<span class="fx-vbp-col" title="${esc(ano)}: ${esc(fmtBRL(valores[i]))}">` +
      `<span class="fx-vbp-trilho"><span class="fx-vbp-bar${i === ultimo ? ' is-ultimo' : ''}" style="height:${h}%"></span></span>` +
      `<span class="fx-vbp-ano">${esc(String(ano).slice(-2))}</span></span>`;
  }).join('');
  const rotulo = `VBP de ${anos[0]} a ${anos[ultimo]}: de ${fmtBRL(valores[0])} a ${fmtBRL(valores[ultimo])}`;
  return `<div class="fx-sub">VBP ${esc(anos[0])}–${esc(anos[ultimo])} <span class="fx-dim">(R$ correntes)</span></div>` +
    `<div class="fx-vbp-serie" role="img" aria-label="${esc(rotulo)}">${cols}</div>`;
}

/** "3º de 25 na regional Cascavel · 45º de 399 no PR" (chave 'vbp' ou 'ha'). */
function linhaPosicao(pos, chave) {
  if (!pos) return null;
  const partes = [];
  const reg = pos.regiao?.[chave];
  if (reg) partes.push(`<b>${reg.pos}º</b> de ${reg.n} na regional ${esc(pos.regiao.nome)}`);
  const est = pos.estado?.[chave];
  if (est) partes.push(`<b>${est.pos}º</b> de ${est.n} no PR`);
  return partes.length ? `<div class="fx-dim">Posição: ${partes.join(' · ')}</div>` : null;
}

/** VBP/ha do município contra a média (soma VBP / soma área) da regional e do PR. */
function linhaMediasHa(pos, valHa) {
  if (!pos) return null;
  const comparar = (rotulo, media) => {
    if (!(media > 0)) return null;
    const dif = Math.round(((valHa - media) / media) * 1000) / 10;
    const up = dif >= 0;
    return `${rotulo} ${fmtBRL(media)}/ha <b class="${up ? 'fx-up' : 'fx-down'}">` +
      `(${up ? '+' : ''}${String(dif).replace('.', ',')}%)</b>`;
  };
  const partes = [
    pos.regiao ? comparar('média da regional', pos.regiao.mediaHa) : null,
    comparar('média do PR', pos.estado?.mediaHa),
  ].filter(Boolean);
  return partes.length ? `<div class="fx-dim">vs ${partes.join(' · ')}</div>` : null;
}

// Objeto (não array): as chaves nomeiam as seções para os grupos de
// fichaGrupos.js e, ao contrário do nome de função, sobrevivem à minificação.
const SECTIONS = {
  ...IPARDES_SECTIONS,
  /**
   * Agroindústrias, malha viária e vínculos regionais. Serve a ficha
   * municipal e a regional (ind já vem somado por getIndicadores).
   */
  territorio({ ind, gerentes }) {
    if (!ind) return null;
    const rows = [
      // Cópia do externo: parte aberta (SIGSIF/OSM) e IDR separados, sem total (total - aberta daria o IDR exato).
      // Na regional/estado do externo o IDR é piso (célula 1-2 conta 1).
      ind.agro_sif !== undefined ? `<div>Agroindústrias: SIGSIF/OSM <b>${fmtN(ind.agro_sif)}</b> · cadastro IDR <b>${ind.agro_idr_parcial ? 'pelo menos ' : ''}${fmtN(ind.agro_idr)}</b></div>`
      : ind.agro_total === undefined ? '' : `<div>Agroindústrias: <b>${fmtN(ind.agro_total)}</b> · IDR <b>${fmtN(ind.agro_idr)}</b> ` +
        `<span class="fx-dim">(${fmtPct(ind.agro_idr, ind.agro_total)} no cadastro IDR)</span></div>`,
      `<div>Estradas: <b>${fmtN(ind.km_total)} km</b> · rurais <b>${fmtN(ind.km_rural)} km</b> ` +
        `<span class="fx-dim">(${fmtPct(ind.km_rural, ind.km_total)})</span></div>`,
      `<div>Rurais conveniadas SEAB 2026: <b>${fmtN(ind.km_conv, 1)} km</b> ` +
        `<span class="fx-dim">(${fmtPct(ind.km_conv, ind.km_rural)} das rurais)</span></div>`,
    ];
    if (ind.associacoes.length) {
      const rotulo = ind.associacoes.length > 1 ? 'Associações' : 'Associação';
      rows.push(`<div>${rotulo}: ${ind.associacoes
        .map((a) => `<b title="${esc(a.nome)}">${esc(a.sigla)}</b>`).join(' · ')}</div>`);
    }
    // Na ficha municipal, regional e chefe regional ficam no topo (fichaCabecalho.js).
    const ger = ind.n > 1 && ind.regionais.length === 1 ? gerenteDaRegional(gerentes, ind.regionais[0]) : null;
    if (ger) rows.push(`<div>Gerente regional: <b>${esc(ger.nome)}</b></div>`);
    const fonteGer = ger ? ` · gerente: RH do IDR${ger.referencia ? ` (${esc(ger.referencia)})` : ''}` : '';
    rows.push(`<div class="fx-dim">Agroindústrias: IDR + SIGSIF · estradas: OSM/DNIT/DER, convênios SEAB · associações: SECID-PR${fonteGer}</div>`);
    return section('Território · IDR/SEAB', rows.join(''));
  },

  /**
   * Extensionistas do IDR no município: só a contagem por formação. Os nomes
   * ficam no tooltip do escritório (camada Unidades do IDR).
   */
  extensionistas({ ext }) {
    if (!ext) return null;
    const porFormacao = ext.grupos
      .map(({ formacao, servidores }) => `${esc(formacao || 'Formação não informada')} <b>${fmtN(servidores.length)}</b>`)
      .join(' · ');
    const hora = ext.geradoEm ? new Date(ext.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    return section('Extensionistas · IDR',
      `<div>Extensionistas no município: <b>${fmtN(ext.total)}</b></div>` +
      `<div class="fx-sub">${porFormacao}</div>` +
      `<div class="fx-dim">IDR-SisPont + Portal da Transparência PR${ext.rh ? ` + ${esc(ext.rh)}` : ''} · nomes no escritório (camada Unidades do IDR)${hora ? ` · ${esc(hora)}` : ''}</div>`);
  },

  /**
   * Assistência técnica no GETEC (SISATER), painel público do sistema: público
   * cadastrado, programado e atendido no ano corrente, extensionistas em
   * equivalente de tempo integral e a razão público/equivalente, que é o que
   * permite comparar municípios e regionais. Organizações por tipo.
   */
  getec({ getec }) {
    if (!getec) return null;
    const rows = [];
    rows.push(`<div>Público cadastrado: <b>${fmtN(getec.existente)}</b>` +
      (getec.programado ? ` · programado <b>${fmtN(getec.programado)}</b> <span class="fx-dim">(${fmtN(getec.pctProgramado, 1)}%)</span>` : '') +
      '</div>');
    rows.push(`<div>Atendidos em ${esc(getec.ano)}: <b>${fmtN(getec.atendido)}</b>` +
      (getec.pctExecutado != null ? ` <span class="fx-dim">(${fmtN(getec.pctExecutado, 1)}% do programado)</span>` : '') +
      '</div>');
    rows.push(`<div>Extensionistas: <b>${fmtN(getec.extensionistas)}</b>` +
      ` <span class="fx-dim">· ${fmtN(getec.equivalente, 2)} em tempo integral</span>` +
      (getec.publicoPorEquivalente != null ? ` · <b>${fmtN(getec.publicoPorEquivalente)}</b> produtores por técnico integral` : '') +
      '</div>');
    if (getec.entidadesAtendidas) rows.push(`<div class="fx-sub">Entidades atendidas: <b>${fmtN(getec.entidadesAtendidas)}</b></div>`);
    if (getec.organizacoes.length) {
      rows.push(`<div class="fx-sub">${getec.organizacoes
        .map((o) => `${esc(o.tipo)} <b>${fmtN(o.existente)}</b>${o.atendido ? ` <span class="fx-dim">(${fmtN(o.atendido)} atendidas)</span>` : ''}`)
        .join(' · ')}</div>`);
    }
    rows.push(`<div class="fx-dim">IDR GETEC, painel público (ano corrente)` +
      (getec.n > 1 ? ` · soma de ${fmtN(getec.n)} municípios` : '') + '</div>');
    return section('Assistência técnica · GETEC', rows.join(''));
  },

  /** Adesão ao SUSAF-PR (mapa ADAPAR + lista de SIMs da SEAB). */
  susaf({ sus }) {
    if (!sus) return null;
    const data = sus.dataMapa ? sus.dataMapa.split('-').reverse().join('/') : '';
    const rodape = `<div class="fx-dim">${esc(sus.fonte)}${data ? ` · mapa de ${esc(data)}` : ''}</div>`;
    if (sus.n > 1) {
      return section('SUSAF-PR', `<div>Aderiram: <b>${fmtN(sus.aderiram)}</b> de ${fmtN(sus.n)} municípios ` +
        `<span class="fx-dim">(${fmtN(sus.viaConsorcio)} via consórcio)</span></div>` +
        `<div>Estabelecimentos indicados: <b>${sus.parcial && sus.estabelecimentos !== null ? 'pelo menos ' : ''}${fmtN(sus.estabelecimentos)}</b></div>` +
        (sus.parcial ? '<div class="fx-dim">Municípios com 1 ou 2 estabelecimentos contam como 1; sem número no mapa ficam de fora (supressão de célula pequena).</div>' : '') +
        rodape);
    }
    if (!sus.adesao) return section('SUSAF-PR', `<div>Não aderiu ao SUSAF-PR</div>${rodape}`);
    const via = sus.adesao === 'consorcio' ? 'via consórcio intermunicipal (consórcio não detalhado)' : 'com SIM próprio';
    const rows = [`<div>Aderiu <b>${via}</b>${sus.suspenso ? ' · <b>suspenso</b>' : ''}</div>`];
    rows.push((sus.semMapa || (sus.estabelecimentos === null && !semPrivado()))
      ? '<div class="fx-dim">Consta na lista de SIMs, mas sem cor no mapa da ADAPAR (conferir)</div>'
      : `<div>Estabelecimentos indicados: <b>${fmtN(sus.estabelecimentos)}</b></div>`);
    if (sus.sim) {
      const contato = [sus.sim.responsavel, sus.sim.telefone, sus.sim.email].filter(Boolean).map(esc).join(' · ');
      if (contato) rows.push(`<div class="fx-sub">SIM: ${contato}</div>`);
    }
    return section('SUSAF-PR', rows.join('') + rodape);
  },

  economia({ info, posVbp, vbpSerie }) {
    if (!info) return null;
    const rows = [];
    if (info.vbp) {
      const { anoA, anoB, valB, deltaPct } = info.vbp;
      const up = deltaPct >= 0;
      rows.push(
        `<div>VBP ${esc(anoA)}→${esc(anoB)}: <b class="${up ? 'fx-up' : 'fx-down'}">` +
          `${up ? '▲ +' : '▼ '}${String(deltaPct).replace('.', ',')}%</b> ` +
          `<span class="fx-dim">(${fmtBRL(valB)})</span></div>`,
      );
      const linha = linhaPosicao(posVbp, 'vbp');
      if (linha) rows.push(linha);
    }
    // Intensidade sobre o TERRITORIO. O denominador e a area total do
    // municipio (IBGE), nao a area plantada, porque metade do VBP vem de
    // criacoes que nao declaram area nenhuma. Como a area nao muda entre os
    // dois anos, esta variacao e por construcao igual a do valor acima — o que
    // esta linha acrescenta e o NIVEL, que e o que permite comparar
    // municipios de tamanhos diferentes. Por isso o R$/ha vem primeiro.
    if (info.vbpHa) {
      const { anoA, anoB, valB, deltaPct } = info.vbpHa;
      const up = deltaPct >= 0;
      const area = Number(info.areaKm2) > 0
        ? ` <span class="fx-dim">· ${Number(info.areaKm2).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} km²</span>`
        : '';
      rows.push(
        `<div>VBP/ha: <b>${fmtBRL(valB)}/ha</b> ` +
          `<b class="${up ? 'fx-up' : 'fx-down'}">${up ? '▲ +' : '▼ '}${String(deltaPct).replace('.', ',')}%</b> ` +
          `<span class="fx-dim">${esc(anoA)}→${esc(anoB)}</span>${area}</div>`,
      );
      const linha = linhaPosicao(posVbp, 'ha');
      if (linha) rows.push(linha);
      const medias = linhaMediasHa(posVbp, valB);
      if (medias) rows.push(medias);
    }
    if (vbpSerie) rows.push(barrasSerieVbp(vbpSerie));
    if (Array.isArray(info.produtos) && info.produtos.length) {
      const maior = info.produtos[0].valor || 1;
      rows.push('<div class="fx-sub">Top 3 produtos (2025)</div>');
      for (const p of info.produtos) {
        // Nomes SEAB vem sem espaco antes do parentese ("Suíno(Para Corte)")
        const nome = String(p.nome).replace(/\(/g, ' (').replace(/\s+\(/g, ' (');
        rows.push(
          `<div class="fx-bar-row"><span class="fx-bar-label fx-bar-label-wide">${esc(nome)}</span>` +
            `<span class="fx-bar-track"><span class="fx-bar-fill" style="width:${Math.round((p.valor / maior) * 100)}%;background:#22d3ee"></span></span>` +
            `<span class="fx-bar-val fx-bar-val-wide">${esc(fmtBRL(p.valor))}</span></div>`,
        );
      }
    }
    return rows.length ? section('Economia agropecuária · SEAB/DERAL', rows.join('')) : null;
  },

  /**
   * Modulo fiscal do municipio (INCRA), logo antes do CAR: e a regua das
   * classes "0-4 MF", "4-10 MF"... Sem ele o operador nao sabe quantos
   * hectares cada classe significa ali. Na ficha regional, a faixa.
   */
  moduloFiscal({ mod }) {
    if (!mod) return null;
    const ha = (v) => `${fmtN(v, Number.isInteger(v) ? 0 : 1)} ha`;
    if (mod.n > 1) {
      const faixa = mod.mfMin === mod.mfMax ? `<b>${ha(mod.mfMin)}</b> em todos` : `de <b>${ha(mod.mfMin)}</b> a <b>${ha(mod.mfMax)}</b>`;
      return section('Módulo fiscal · INCRA', `<div>1 módulo fiscal: ${faixa} nos ${fmtN(mod.n)} municípios</div>`);
    }
    return section(
      'Módulo fiscal · INCRA',
      `<div>1 módulo fiscal = <b>${ha(mod.mf)}</b></div>` +
      `<div class="fx-sub">Pequena propriedade até <b>${ha(mod.pequenaAteHa)}</b> (4 MF) · ` +
        `média até <b>${ha(mod.mediaAteHa)}</b> (15 MF)</div>` +
      `<div class="fx-dim">Módulo rural (exploração indefinida): ${ha(mod.mei)} · ` +
        `fração mínima de parcelamento: ${ha(mod.fmp)}</div>`,
    );
  },

  /**
   * Estrutura fundiaria declarada no CAR (imoveis ATIVOS), por classe de
   * modulos fiscais. Duas barras por classe: quantos imoveis e quanta area.
   *
   * As duas juntas sao o ponto — e a assimetria entre elas que diz alguma
   * coisa. "Metade dos imoveis em 8% da area" e um retrato de estrutura
   * fundiaria; so a contagem, ou so a area, nao e.
   */
  fundiaria({ car }) {
    if (!car) return null;
    const nf = (v, casas = 0) => Number(v).toLocaleString('pt-BR', {
      minimumFractionDigits: casas, maximumFractionDigits: casas,
    });
    // Percentual com UMA casa abaixo de 10%: arredondar a classe ">50 MF" de
    // 0,1% para "0%" diria que não há imóvel grande nenhum, bem ao lado da
    // barra de área mostrando que eles ocupam 7% do município. A concentração
    // fundiária mora justamente nessa assimetria; ela não pode sumir no
    // arredondamento.
    const pct = (v) => nf(v, v > 0 && v < 10 ? 1 : 0);
    const linhas = car.linhas.map(({ classe, n, ha, pctN, pctHa }) => (
      `<div class="fx-car-row">` +
        `<span class="fx-car-label">${esc(classe)} MF</span>` +
        `<span class="fx-car-bars">` +
          `<span class="fx-car-track" title="${nf(n)} imóveis">` +
            `<span class="fx-car-fill" style="width:${pctN.toFixed(1)}%;background:#22d3ee"></span></span>` +
          `<span class="fx-car-track" title="${nf(ha)} ha">` +
            `<span class="fx-car-fill" style="width:${pctHa.toFixed(1)}%;background:#fbbf24"></span></span>` +
        `</span>` +
        `<span class="fx-car-val">${pct(pctN)}% · ${pct(pctHa)}%</span>` +
      `</div>`
    ));
    // A leitura que o operador levaria embora, dita em palavras: sem isto as
    // barras exigem que ele compare duas larguras de cabeca.
    const pequenos = car.linhas[0];
    const grandes = car.linhas[car.linhas.length - 1];
    const takeaway = pequenos.pctN >= 1
      ? `<div class="fx-sub">Até 4 MF: <b>${pct(pequenos.pctN)}%</b> dos imóveis em ` +
        `<b>${pct(pequenos.pctHa)}%</b> da área` +
        (grandes.n ? ` · acima de 50 MF: <b>${pct(grandes.pctN)}%</b> em <b>${pct(grandes.pctHa)}%</b>` : '') +
        `</div>`
      : '';
    return section(
      'Estrutura fundiária · CAR (ativos)',
      `<div>${nf(car.totalImoveis)} imóveis · ${nf(car.totalHa)} ha declarados</div>` +
      takeaway +
      `<div class="fx-car-legenda">` +
        `<span class="fx-car-chave" style="background:#22d3ee"></span>% dos imóveis · ` +
        `<span class="fx-car-chave" style="background:#fbbf24"></span>% da área` +
      `</div>` +
      linhas.join('') +
      `<div class="fx-dim">Módulos fiscais; CAR é declaratório, não cadastro fundiário.</div>`,
    );
  },

  demografia({ info }) {
    if (!info || (!info.pop && !info.nascidos && !info.obitos)) return null;
    const rows = [];
    if (info.pop) {
      rows.push(
        `<div>População (${esc(info.pop.ano)}): <b>${Number(info.pop.valor).toLocaleString('pt-BR')}</b> habitantes</div>`,
      );
    }
    if (info.nascidos || info.obitos) {
      const ano = info.nascidos?.ano || info.obitos?.ano;
      const partes = [];
      if (info.nascidos) partes.push(`<b class="fx-up">${Number(info.nascidos.valor).toLocaleString('pt-BR')}</b> nascimentos`);
      if (info.obitos) partes.push(`<b>${Number(info.obitos.valor).toLocaleString('pt-BR')}</b> óbitos`);
      rows.push(`<div>${partes.join(' · ')} <span class="fx-dim">(${esc(ano)})</span></div>`);
      if (info.nascidos && info.obitos) {
        const saldo = info.nascidos.valor - info.obitos.valor;
        rows.push(
          `<div class="fx-dim">Saldo vegetativo: <b class="${saldo >= 0 ? 'fx-up' : 'fx-down'}">${saldo >= 0 ? '+' : ''}${saldo.toLocaleString('pt-BR')}</b></div>`,
        );
      }
    }
    return section('População · IBGE', rows.join(''));
  },

  /** CAF do MDA (bucket privado): contagem, série, renda e perfil. Município e regional. */
  caf({ caf }) {
    return secaoCaf(caf);
  },

  /** Unidades de Referência cadastradas no GETEC (bucket privado), por projeto. Município e regional. */
  ursGetec({ urs }) {
    if (!urs) return null;
    const titulo = 'Unidades de Referência · GETEC';
    if (urs.total === 0) return section(titulo, '<div>Nenhuma UR cadastrada no GETEC</div>');
    const linhas = urs.projetos.map(([proj, n]) => ({ label: proj, curto: proj.replace(/^Grãos: /, 'Grãos '), color: getecCor(proj), n }));
    return section(titulo,
      `<div>URs cadastradas: <b>${urs.parcial && urs.total !== null ? 'pelo menos ' : ''}${fmtN(urs.total)}</b>` +
      `${urs.comPonto === undefined ? '' : ` · ${fmtN(urs.comPonto)} com ponto da propriedade`}</div>` +
      `<div class="fx-sub">Por projeto</div>${barrasClasse(linhas)}` +
      '<div class="fx-dim">IDR-Paraná · GETEC (SISATER), cadastro do ano · ponto pela família na CAF ou pela ADAPAR; ' +
      'sem ponto, no centro do município · pontos na camada URs do GETEC</div>' +
      (urs.parcial ? '<div class="fx-dim">Números mínimos: cada município com 1 ou 2 URs num projeto conta como 1; projeto só com 1 ou 2 URs fica fora da lista (supressão de célula pequena).</div>' : ''));
  },

  /** Propriedades com exploração pecuária ativa (ADAPAR, bucket privado), por atividade e DAP/CAF. */
  exploracoesPecuarias({ adp }) {
    if (!adp) return null;
    const titulo = 'Exploração pecuária · ADAPAR';
    if (adp.total === 0) return section(titulo, '<div>Nenhuma propriedade com exploração pecuária ativa no cadastro</div>');
    const linhas = (rotulos, curtos, cores, ns) => rotulos
      .map((label, i) => ({ label, curto: curtos[i], color: cores[i], n: ns[i] })).filter((l) => l.n > 0);
    return section(titulo,
      `<div>Propriedades com exploração pecuária ativa: <b>${adp.parcial && adp.total !== null ? 'pelo menos ' : ''}${fmtN(adp.total)}</b></div>` +
      `<div class="fx-sub">Por atividade</div>${barrasClasse(linhas(adp.atividades, ATIVIDADES_CURTO, ATIVIDADES_CORES, adp.a))}` +
      (adp.grupos.length ? `<div class="fx-sub">Por DAP/CAF no cadastro</div>${barrasClasse(linhas(adp.grupos, adp.grupos, EXPLORACOES_CORES, adp.g))}` : '') +
      (adp.parcial ? '<div class="fx-dim">Números mínimos: cada município com 1 ou 2 propriedades numa atividade conta como 1; atividade só com 1 ou 2 fica fora da lista (supressão de célula pequena).</div>' : '') +
      `<div class="fx-dim">ADAPAR · cadastro de ${esc(periodo(adp.referencia))}, propriedades com coordenada; atividade pelos ` +
      `${esc(adp.fonteAtividade)} na mesma coordenada (sem espécie: propriedade nova, coordenada alterada ou só ovinos, ` +
      'caprinos ou equinos, fora desses cadastros); a mesma coordenada com os mesmos produtores conta uma vez · pontos na ' +
      'camada Propriedades com exploração pecuária</div>');
  },

  /**
   * Proteção social (MDS · MI Social): CadÚnico, Bolsa Família e as duas
   * políticas do MDS voltadas ao agricultor (Fomento Rural e PAA). Cada
   * grupo tem o seu mês; o rodapé diz qual.
   */
  protecaoSocial({ ps }) {
    if (!ps?.cad_familias && !ps?.rural) return null;
    const mes = mesAno;
    const rows = [];
    if (ps.cad_familias) {
      rows.push(`<div>CadÚnico: <b>${fmtN(ps.cad_familias)}</b> famílias` +
        (ps.cad_pessoas && ps.populacao
          ? ` <span class="fx-dim">(${fmtN(ps.cad_pessoas)} pessoas, ${fmtPct(ps.cad_pessoas, ps.populacao)} da população)</span>`
          : '') + '</div>');
    }
    if (ps.cad_familias_pobreza) {
      rows.push(`<div class="fx-sub">Em situação de pobreza: <b>${fmtN(ps.cad_familias_pobreza)}</b> famílias ` +
        `<span class="fx-dim">(${fmtPct(ps.cad_familias_pobreza, ps.cad_familias)} das cadastradas)</span></div>`);
    }
    if (ps.pbf_familias) {
      const povos = [
        ps.pbf_indigenas ? `${fmtN(ps.pbf_indigenas)} indígenas` : '',
        ps.pbf_quilombolas ? `${fmtN(ps.pbf_quilombolas)} quilombolas` : '',
      ].filter(Boolean).join(' · ');
      rows.push(`<div>Bolsa Família: <b>${fmtN(ps.pbf_familias)}</b> famílias` +
        (povos ? ` <span class="fx-dim">(${povos})</span>` : '') + '</div>');
    }
    if (ps.fomento_familias) {
      rows.push(`<div>Fomento Rural: <b>${fmtN(ps.fomento_familias)}</b> ${ps.fomento_familias === 1 ? 'família atendida' : 'famílias atendidas'} <span class="fx-dim">(acumulado)</span></div>`);
    }
    const anoPaa = ps.periodos.paa?.slice(0, 4);
    if (ps.paa_agricultores) {
      rows.push(`<div>PAA ${esc(anoPaa)}: <b>${fmtN(ps.paa_agricultores)}</b> ${ps.paa_agricultores === 1 ? 'agricultor fornecedor' : 'agricultores fornecedores'}` +
        (ps.paa_valor ? ` <span class="fx-dim">· ${fmtBRL(ps.paa_valor)} pagos</span>` : '') + '</div>');
    } else if (anoPaa) {
      rows.push(`<div class="fx-dim">Sem compras do PAA registradas em ${esc(anoPaa)}</div>`);
    }
    if (ps.periodos.cadunico) {
      rows.push(`<div class="fx-dim">MI Social, ${esc(mes(ps.periodos.cadunico))}` +
        (ps.n > 1 ? ` · soma de ${fmtN(ps.n)} municípios` : '') + '</div>');
    }
    const r = ps.rural;
    if (r?.familias) {
      // Um município: contagem suprimida vira "menos de 5". Recorte: fica fora da soma (nota).
      const q = (k, rotulo) => {
        if (r[k]) return `${fmtN(r[k])} ${rotulo}`;
        return r.n <= 1 && r.suprimidos.includes(k) ? `menos de 5 ${rotulo}` : '';
      };
      const junta = (...partes) => partes.filter(Boolean).join(' · ');
      const pobreza = junta(
        r.extrema_pobreza ? `<b>${fmtN(r.extrema_pobreza)}</b> em extrema pobreza (${fmtPct(r.extrema_pobreza, r.familias)})` : '',
        q('pobreza', 'em pobreza'),
      );
      const moradia = junta(q('sem_agua_canalizada', 'sem água canalizada'), q('sem_banheiro', 'sem banheiro'));
      const povos = junta(q('indigenas', 'indígenas'), q('quilombolas', 'quilombolas'));
      rows.push(
        `<div class="fx-sub" style="margin-top:8px">Famílias rurais no CadÚnico · ${esc(mes(r.referencia))}</div>` +
        `<div><b>${fmtN(r.familias)}</b> famílias rurais · ${fmtN(r.pessoas ?? 0)} pessoas</div>` +
        (pobreza ? `<div class="fx-sub">${pobreza}</div>` : '') +
        (moradia ? `<div class="fx-sub">${moradia}</div>` : '') +
        (povos ? `<div class="fx-sub">${povos}</div>` : '') +
        `<div class="fx-dim">Extração do IDR-Paraná (acesso restrito); não comparável ao total do MI Social acima` +
          (r.n > 1 && r.suprimidos.length ? '; contagens abaixo de 5 ficam fora da soma' : '') + '</div>',
      );
    }
    return section('Proteção social · MDS', rows.join(''));
  },

  seguranca({ info }) {
    const s = info?.seguranca;
    if (!s) return null;
    const rows = [
      `<div>Vítimas de crimes violentos em ${esc(s.ano)}: <b>${Number(s.vitimas).toLocaleString('pt-BR')}</b>` +
        (s.taxa100k != null ? ` <span class="fx-dim">· ${String(s.taxa100k).replace('.', ',')}/100 mil hab.</span>` : '') +
        '</div>',
    ];
    if (s.vitimasPrev != null) {
      const delta = s.vitimas - s.vitimasPrev;
      rows.push(
        `<div class="fx-dim">Ano anterior: ${Number(s.vitimasPrev).toLocaleString('pt-BR')} ` +
          `(<b class="${delta <= 0 ? 'fx-up' : 'fx-down'}">${delta > 0 ? '+' : ''}${delta}</b>)</div>`,
      );
    }
    rows.push('<div class="fx-dim">Última série municipal publicada pelo SINESP (2018-2022).</div>');
    return section('Segurança pública · SINESP', rows.join(''));
  },

  risco({ ficha }) {
    const r = Array.isArray(ficha.irtc) ? ficha.irtc[0] : null;
    if (!r) return null;
    const nivel = String(r.risk_level ?? 'baixo');
    const cor = RISK_COLORS[nivel] ?? '#22c55e';
    return section(
      'Risco territorial · IRTC',
      `<div class="fx-irtc"><span class="fx-irtc-score" style="color:${cor}">${Number(r.irtc_score).toFixed(0)}</span>` +
        `<span class="fx-irtc-nivel" style="color:${cor}">${esc(nivel.toUpperCase())}</span>` +
        `<span class="fx-dim">dom.: ${esc(r.dominant_domain ?? '—')} · cobertura ${(Number(r.data_coverage) * 100).toFixed(0)}%</span></div>` +
        // has_* (IRTC v1.1): dominio sem medicao vira "sem dado", nao 0
        bar('Clima', r.risk_clima, '#38bdf8', r.has_clima) +
        bar('Saúde', r.risk_saude, '#f472b6', r.has_saude) +
        bar('Ambiente', r.risk_ambiente, '#fb923c', r.has_ambiente) +
        bar('Hidro', r.risk_hidro, '#60a5fa', r.has_hidro) +
        bar('Ar', r.risk_ar, '#a3a3a3', r.has_ar),
    );
  },

  saude({ ficha }) {
    const serie = Array.isArray(ficha.dengueSerie) ? ficha.dengueSerie : [];
    if (!serie.length) return null;
    const ultima = serie[0];
    const nivel = Math.trunc(Number(ultima.alert_level ?? 1)) || 1;
    const corNivel = ['', '#22c55e', '#eab308', '#f97316', '#ef4444'][nivel] ?? '#22c55e';
    const maxCasos = Math.max(1, ...serie.map((s) => Number(s.cases ?? 0)));
    const spark = [...serie]
      .reverse()
      .map((s) => {
        const h = Math.max(2, Math.round((Number(s.cases ?? 0) / maxCasos) * 26));
        return `<span class="fx-spark-bar" style="height:${h}px" title="SE ${s.epidemiological_week}/${s.year}: ${s.cases} casos"></span>`;
      })
      .join('');
    const proj = Array.isArray(ficha.dengueProj) && ficha.dengueProj.length
      ? ficha.dengueProj[ficha.dengueProj.length - 1]
      : null;
    return section(
      'Dengue · InfoDengue',
      `<div>SE ${ultima.epidemiological_week}/${ultima.year}: <b>${ultima.cases} casos</b> ` +
        `<span style="color:${corNivel}">· nível ${nivel}</span> ` +
        `<span class="fx-dim">· inc. ${Number(ultima.incidence_rate ?? 0).toFixed(1)}/100k</span></div>` +
        `<div class="fx-spark">${spark}</div>` +
        (proj
          ? `<div class="fx-dim">Projeção (etl-dengue): tendência <b>${esc(proj.trend)}</b>, ` +
            `~${Math.round(proj.projected_cases)} casos na SE ${proj.projected_week}/${proj.projected_year}</div>`
          : ''),
    );
  },

  ambiente({ ficha }) {
    const focos = ficha.focos && !ficha.focos.error ? ficha.focos : null;
    const anomalias = Array.isArray(ficha.anomalias) ? ficha.anomalias : [];
    if (!focos && !anomalias.length) return null;
    const rows = [];
    if (focos) {
      rows.push(
        `<div>Focos de calor (NASA FIRMS): <b>${focos.d7}</b> em 7 dias · <b>${focos.d30}</b> em 30 dias</div>`,
      );
    }
    for (const a of anomalias) {
      rows.push(
        `<div class="fx-warn">Anomalia ${esc(a.indicator)}: z=${Number(a.z_score).toFixed(1)} ` +
          `(obs. ${Number(a.observed_value).toFixed(1)})</div>`,
      );
    }
    return section('Ambiente · FIRMS + detector', rows.join(''));
  },

  /**
   * Focos de calor do INPE (Programa Queimadas), 30 dias, ao vivo. Destaque =
   * satélite de referência (série comparável); todos os satélites, último foco
   * e máximos em seguida; na regional, os municípios com mais focos.
   */
  queimadasInpe({ inpe }) {
    if (!inpe) return null;
    const { ref, todos, municipios, regional } = inpe;
    const quando = (ms) => new Date(ms).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    }).replace(',', '');
    const rows = [];
    if (ref) {
      rows.push(`<div>Satélite de referência${ref.satelite ? ` (${esc(ref.satelite)})` : ''}: ` +
        `<b>${fmtN(ref.d30)}</b> em 30 dias · <b>${fmtN(ref.d7)}</b> em 7 dias</div>`);
    }
    if (todos) {
      rows.push(`<div class="fx-dim">Todos os satélites: ${fmtN(todos.h48)} em 48 h · ${fmtN(todos.d7)} em 7 dias · ${fmtN(todos.d30)} em 30 dias</div>`);
      if (todos.ultimo) {
        rows.push(`<div>Último foco: <b>${esc(quando(todos.ultimo.ms))}</b>` +
          `${regional ? ` em ${esc(todos.ultimo.municipio)}` : ''} <span class="fx-dim">(${esc(todos.ultimo.satelite)})</span></div>`);
      }
      const maximos = [];
      if (todos.frpMax !== null) maximos.push(`FRP máx. <b>${fmtN(todos.frpMax, 1)} MW</b>`);
      if (todos.riscoMax !== null) maximos.push(`risco de fogo máx. <b>${fmtN(todos.riscoMax, 2)}</b>`);
      if (todos.diasSemChuvaMax > 0) maximos.push(`até <b>${fmtN(todos.diasSemChuvaMax)}</b> dias sem chuva`);
      if (maximos.length) rows.push(`<div>${maximos.join(' · ')}</div>`);
    } else {
      rows.push('<div class="fx-dim">Todos os satélites: o INPE não respondeu a tempo</div>');
    }
    if (ref?.incompleto || todos?.incompleto) {
      rows.push('<div class="fx-warn">Consulta ao INPE incompleta (resposta cortada ou ano anterior indisponível): as contagens podem estar abaixo do real</div>');
    }
    if (municipios.length) {
      rows.push(`<div>Mais focos: ${municipios.map((m) => `${esc(m.nome)} <b>${fmtN(m.n)}</b>`).join(' · ')}</div>`);
    }
    rows.push('<div class="fx-dim">INPE · Programa Queimadas · ao vivo · um fogo pode gerar vários focos; a série comparável é a do satélite de referência · pontos na camada Focos de calor INPE</div>');
    return section('Focos de calor · INPE', rows.join(''));
  },

  clima({ ficha }) {
    const c = Array.isArray(ficha.clima) ? ficha.clima[0] : null;
    if (!c) return null;
    const parts = [];
    if (c.temperature !== null) parts.push(`${Number(c.temperature).toFixed(1)}°C`);
    if (c.humidity !== null) parts.push(`UR ${Number(c.humidity).toFixed(0)}%`);
    if (c.precipitation !== null) parts.push(`precip. ${Number(c.precipitation).toFixed(1)} mm`);
    if (c.wind_speed !== null) parts.push(`vento ${Number(c.wind_speed).toFixed(1)} m/s`);
    return section(
      'Clima local · INMET',
      `<div>${parts.join(' · ') || '—'}</div>` +
        `<div class="fx-dim">${esc(c.station_name ?? '')} · ${esc(String(c.observed_at ?? '').slice(0, 16).replace('T', ' '))}</div>`,
    );
  },

  climaHistorico({ climaHist }) {
    const c = climaHist?.resumo;
    if (!c) return null;
    const { normal: periodo = [1990, 2019] } = climaHist.meta || {};
    const n = (v, casas = 0) => (v === null || v === undefined
      ? '—'
      : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
    const sinal = (v, casas) => (v > 0 ? `+${n(v, casas)}` : n(v, casas));
    const rows = [
      `<div class="fx-sub">Normal ${periodo[0]}–${periodo[1]}</div>`,
      `<div>Chuva <b>${n(c.pr)} mm/ano</b> · Tméd <b>${n(c.tmed, 1)} °C</b> · ETo ${n(c.eto)} mm</div>`,
      `<div>Balanço P−ETo: <b class="${c.balanco >= 0 ? 'fx-up' : 'fx-down'}">${sinal(c.balanco, 0)} mm/ano</b>` +
        (c.mesesDeficit ? ` <span class="fx-dim">· ${c.mesesDeficit} ${c.mesesDeficit === 1 ? 'mês' : 'meses'} com déficit</span>` : '') +
        '</div>',
      `<div>Geada (Tmín ≤ 3 °C): <b>${n(c.geada3)} dias/ano</b> <span class="fx-dim">· ≤ 0 °C: ${n(c.geada0)}</span></div>`,
      `<div>Tmáx ≥ 35 °C: <b>${n(c.calor35)} dias/ano</b> <span class="fx-dim">· chuva ≥ 50 mm: ${n(c.chuva50)} dias/ano</span></div>`,
    ];

    // Chuva mensal normal; mes em que a chuva nao cobre a ETo fica ambar.
    const pr = c.normal?.pr || [];
    const eto = c.normal?.eto || [];
    if (pr.length === 12) {
      const max = Math.max(1, ...pr.map((v) => Number(v) || 0), ...eto.map((v) => Number(v) || 0));
      const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
      const barras = pr.map((v, i) => {
        const h = Math.max(2, Math.round(((Number(v) || 0) / max) * 26));
        const deficit = eto[i] !== null && eto[i] !== undefined && v < eto[i];
        return `<span class="fx-spark-bar" style="height:${h}px;background:${deficit ? '#f59e0b' : '#7da2d6'}" ` +
          `title="${meses[i]}: chuva ${n(v)} mm · ETo ${n(eto[i])} mm"></span>`;
      }).join('');
      rows.push(`<div class="fx-spark">${barras}</div>`);
    }

    if (c.tendTmed !== null && c.tendTmed !== undefined) {
      const sig = (s) => (s ? '' : ' <span class="fx-dim">(n.s.)</span>');
      const anos = climaHist.meta?.serieTemperatura || [1961, 2019];
      rows.push(
        `<div>Tendência ${anos[0]}–${anos[1]}: <b class="${c.tendTmed > 0 ? 'fx-warn' : ''}">${sinal(c.tendTmed, 2)} °C/década</b>${sig(c.tendTmedSig)}` +
          (c.tendPrPct !== null && c.tendPrPct !== undefined
            ? ` · chuva ${sinal(c.tendPrPct, 1)}%/década${sig(c.tendPrSig)}`
            : '') +
          '</div>',
      );
    }

    const serie = climaHist.serie?.tmed;
    if (Array.isArray(serie) && serie.some((v) => v !== null)) {
      const validos = serie.filter((v) => v !== null);
      const lo = Math.min(...validos);
      const hi = Math.max(...validos);
      const ano0 = climaHist.serie.anos?.tmed?.[0] ?? 1961;
      const barras = serie.map((v, i) => {
        if (v === null) return '<span class="fx-spark-bar fx-spark-thin" style="height:0"></span>';
        const h = Math.max(2, Math.round(((v - lo) / Math.max(0.1, hi - lo)) * 26));
        return `<span class="fx-spark-bar fx-spark-thin" style="height:${h}px;background:#a39875" title="${ano0 + i}: ${n(v, 1)} °C"></span>`;
      }).join('');
      rows.push(`<div class="fx-sub">Tméd anual ${ano0}–${ano0 + serie.length - 1}</div><div class="fx-spark fx-spark-dense">${barras}</div>`);
    }

    rows.push('<div class="fx-dim">BR-DWGD · grade 0,1° (~11 km) · Xavier et al. 2022</div>');
    return section('Clima histórico · BR-DWGD', rows.join(''));
  },

  /** Relevo: altitude do MDE do IDR e declividade da ZEE-PR, área por classe. */
  relevo({ fis }) {
    if (!fis?.alt && !fis?.decl.length) return null;
    const ha = (l) => ({ ...l, n: Math.round(l.n) });
    const rows = [];
    if (fis.alt) {
      rows.push(`<div>Altitude: <b>${fmtN(fis.alt.min)}</b> a <b>${fmtN(fis.alt.max)} m</b> · média <b>${fmtN(fis.alt.med)} m</b> ` +
        `<span class="fx-dim">(amplitude ${fmtN(fis.alt.max - fis.alt.min)} m)</span></div>`);
      rows.push(`<div class="fx-sub">Área por faixa de altitude (ha)</div>${barrasClasse(fis.alt.faixas.map(ha))}`);
    }
    if (fis.decl.length) {
      // % sobre a área com classe de relevo: mancha urbana e rio não são terreno plano.
      const total = fis.decl.filter((l) => !l.semRelevo).reduce((a, l) => a + l.n, 0);
      const forte = fis.decl.filter((l) => l.key === '20 a 45' || l.key === '>45').reduce((a, l) => a + l.n, 0);
      rows.push(`<div class="fx-sub">Declividade (ha) · acima de 20 %: <b>${fmtPct(forte, total)}</b> da área com relevo classificado</div>` +
        barrasClasse(fis.decl.map(ha)));
    }
    rows.push(`<div class="fx-dim">Altitude: ${esc(fis.fonte.altitude)} · declividade: ${esc(fis.fonte.declividade)} · ` +
      'curvas de nível de 10/20 m e hipsometria nas camadas da aba Aspectos físicos</div>');
    return section('Relevo · MDE IDR + ZEE-PR', rows.join(''));
  },

  /** Drenagem (km e densidade) e nascentes (contagem e densidade). */
  hidrografia({ fis, otto }) {
    if (!fis) return null;
    const km2 = fis.areaHa / 100;
    const dens = (v, un) => (km2 > 0 ? ` <span class="fx-dim">(${fmtN(v / km2, 2)} ${un})</span>` : '');
    const classe = { sanepar: 'Sanepar', idr: 'IDR-Paraná' };
    const mananciais = otto?.mananciais.length
      ? otto.mananciais.map((m) => `<b>${esc(m.nome)}</b> <span class="fx-dim">(${classe[m.classe] ?? esc(m.classe)})</span>`).join(' · ')
      : 'nenhum';
    const ottoTxt = otto
      ? `<div>${otto.n != null ? `Ottobacias do IDR: <b>${fmtN(otto.n)}</b> · ` : ''}mananciais de abastecimento: ${mananciais}</div>`
      : '';
    return section('Hidrografia · IAT + FBDS',
      `<div>Drenagem: <b>${fmtN(fis.drenKm)} km</b>${dens(fis.drenKm, 'km/km²')}</div>` +
      `<div>Nascentes: <b>${fmtN(fis.nascentes)}</b>${dens(fis.nascentes, 'por km²')}</div>` +
      ottoTxt +
      `<div class="fx-dim">${esc(fis.fonte.drenagem)} · ${esc(fis.fonte.nascentes)} · recortadas pela divisa municipal` +
      `${otto ? ` · ottobacias: ${esc(otto.fonte)}` : ''}</div>`);
  },

  /** Uso e cobertura da terra (IAT 2012-2016), área por classe. */
  usoSolo({ fis }) {
    if (!fis?.uso.length) return null;
    const total = fis.uso.reduce((a, l) => a + l.n, 0);
    const linhas = fis.uso.map((l) => ({ ...l, n: Math.round(l.n), curto: `${l.curto} · ${fmtPct(l.n, total)}` }));
    return section('Uso do solo · IAT 2012-2016',
      `<div>${fmtN(total)} ha mapeados</div>` +
      `<div class="fx-sub">Área por classe (ha)</div>${barrasClasse(linhas)}` +
      `<div class="fx-dim">${esc(fis.fonte.uso)} · nível II · desenho na camada Uso do solo, ` +
        `${fis.n > 1 ? 'um município por vez (clique num deles)' : 'com o município selecionado'}</div>`);
  },

  /**
   * Outorgas de uso da água vigentes do IAT (SIGARH + CRH), por tipo e atividade, ao vivo
   * do GeoPR. Município e regional (a consulta soma a lista de IBGEs).
   */
  outorgas({ out }) {
    if (!out) return null;
    if (!out.total) return section('Outorgas de água · IAT', '<div>Nenhuma outorga vigente no IAT</div>');
    return section('Outorgas de água · IAT',
      `<div>Outorgas vigentes: <b>${fmtN(out.total)}</b></div>` +
      `<div class="fx-sub">Por tipo</div>${barrasClasse(out.linhas)}` +
      `<div class="fx-sub">Por atividade</div>${barrasClasse(out.atividades)}` +
      `<div class="fx-dim">IAT/GeoPR · SIGARH ${fmtN(out.sigarh)} + CRH ${fmtN(out.crh)} · inclui usos independentes de outorga · consulta ao vivo · pontos na camada Outorgas de uso da água</div>`);
  },

  /** Licenciamento ambiental do IAT com validade em dia, por modalidade e atividade. */
  licenciamento({ lic }) {
    if (!lic) return null;
    if (!lic.total) return section('Licenciamento ambiental · IAT', '<div>Nenhuma licença com validade em dia no IAT</div>');
    return section('Licenciamento ambiental · IAT',
      `<div>Licenças com validade em dia: <b>${fmtN(lic.total)}</b></div>` +
      `<div class="fx-sub">Por modalidade</div>${barrasClasse(lic.linhas)}` +
      `<div class="fx-sub">Por atividade</div>${barrasClasse(lic.atividades)}` +
      '<div class="fx-dim">IAT/GeoPR · SIA + SGA · inclui dispensas e declarações de inexigibilidade · consulta ao vivo · pontos na camada Licenciamento ambiental</div>');
  },

  /**
   * VIGIAGUA/SISAGUA (Ministério da Saúde): população por forma de
   * abastecimento e, nos últimos 12 meses, quanto das análises do setor saúde
   * ficou fora do padrão da Portaria GM/MS 888/2021. Município e regional.
   */
  vigiagua({ vig: va }) {
    if (!va) return null;
    const NOME = { SAA: 'Rede (SAA)', SAC: 'Coletiva (SAC)', SAI: 'Individual (SAI)' };
    const formas = FORMAS.filter((f) => va.pop[f] || va.vig[f]);
    const popTotal = formas.reduce((a, f) => a + (va.pop[f]?.pop ?? 0), 0);
    const rows = [];
    if (popTotal) {
      rows.push(`<div>População abastecida (cadastro ${esc(va.anoCadastro)}): <b>${fmtN(popTotal)}</b> · ` +
        formas.filter((f) => va.pop[f]).map((f) => `${f} <b>${fmtN(va.pop[f].pop)}</b> <span class="fx-dim">(${fmtN(va.pop[f].n)})</span>`).join(' · ') +
        '</div>');
    }
    if (va.captacao.sup + va.captacao.sub) {
      rows.push(`<div>Pontos de captação: <b>${fmtN(va.captacao.sup + va.captacao.sub)}</b> ` +
        `<span class="fx-dim">(${fmtN(va.captacao.sub)} subterrâneos · ${fmtN(va.captacao.sup)} superficiais)</span></div>`);
    }
    const pct = (par) => (par?.[0] ? `<b>${fmtPct(par[1], par[0])}</b> <span class="fx-dim">de ${fmtN(par[0])}</span>` : '<span class="fx-dim">—</span>');
    const comVig = formas.filter((f) => va.vig[f]);
    if (comVig.length) {
      const ini = va.periodo.inicio.split('-').reverse().join('/');
      const fim = va.periodo.fim.split('-').reverse().join('/');
      rows.push(`<div class="fx-sub">Vigilância ${esc(ini)} a ${esc(fim)} · % das análises fora do padrão</div>`);
      for (const f of comVig) {
        const v = va.vig[f];
        rows.push(`<div><b>${NOME[f]}</b> · ${fmtN(v.amostras)} amostras<br>E. coli ${pct(v.ec)} · coliformes ${pct(v.ct)} · ` +
          `turbidez &gt; 5 uT ${pct(v.tu)}${f === 'SAI' ? '' : ` · cloro &lt; 0,2 mg/L ${pct(v.cl)}`}</div>`);
      }
    } else {
      rows.push('<div class="fx-dim">Sem análises de vigilância nos últimos 12 meses</div>');
    }
    rows.push(`<div class="fx-dim">${esc(va.fonte)} · padrão: Portaria GM/MS 888/2021 · pontos de SAA/SAC na camada Captação para consumo humano</div>`);
    return section('Água para consumo humano · VIGIAGUA', rows.join(''));
  },

  /** Fontes protegidas pelo IDR (solo-cimento para captação), por tipo e ano. */
  fontesProtegidas({ fontes }) {
    if (!fontes) return null;
    const fonteRef = 'IDR-Paraná · Proteção de Fontes, planilha de ' + fontes.referencia.split('-').reverse().join('/');
    if (!fontes.total) {
      return section('Proteção de fontes · IDR', `<div>Nenhuma fonte protegida na planilha</div><div class="fx-dim">${esc(fonteRef)}</div>`);
    }
    const tipos = Object.entries(fontes.tipos).map(([t, n]) => `${fmtN(n)} ${esc(t.toLowerCase())}`).join(' · ');
    const anos = Object.entries(fontes.porAno).sort(([a], [b]) => a.localeCompare(b)).slice(-6)
      .map(([a, n]) => `${esc(a)} <b>${fmtN(n)}</b>`).join(' · ');
    return section('Proteção de fontes · IDR',
      `<div>Fontes protegidas: <b>${fmtN(fontes.total)}</b> <span class="fx-dim">(${tipos})</span></div>` +
      (anos ? `<div class="fx-sub">Últimos anos: ${anos}</div>` : '') +
      `<div class="fx-dim">${esc(fonteRef)} · nascentes com solo-cimento para captação · pontos na camada Fontes protegidas</div>`);
  },

  /** Coletores de esporos do Manejo.App: total e quantos já detectaram esporo. */
  coletoresEsporos({ coletores }) {
    if (!coletores) return null;
    const corpo = coletores.total
      ? `<div>Coletores: <b>${fmtN(coletores.total)}</b> · com esporo: <b>${fmtN(coletores.comEsporo)}</b></div>`
      : '<div>Nenhum coletor de esporos cadastrado</div>';
    return section('Coletores de esporos · Manejo.App',
      `${corpo}<div class="fx-dim">Manejo.App · IDR-Paraná · pontos na camada Manejo: coletores de esporos</div>`);
  },

  hidro({ ficha }) {
    const rios = Array.isArray(ficha.rios) ? ficha.rios : [];
    const cemaden = Array.isArray(ficha.cemaden) ? ficha.cemaden : [];
    if (!rios.length && !cemaden.length) return null;
    const rows = [];
    for (const r of rios) {
      const cor = { normal: '#22c55e', attention: '#eab308', alert: '#f97316', emergency: '#ef4444' }[r.alert_level] ?? '#22c55e';
      rows.push(
        `<div>${esc(r.river_name ?? '')} · ${esc(r.station_name ?? '')}: ` +
          `<b>${r.level_cm !== null ? `${Number(r.level_cm).toFixed(0)} cm` : '—'}</b> ` +
          `<span style="color:${cor}">${esc(String(r.alert_level ?? 'normal').toUpperCase())}</span></div>`,
      );
    }
    for (const a of cemaden) {
      rows.push(
        `<div class="fx-warn">CEMADEN ${esc(a.alert_type ?? '')} · ${esc(String(a.severity ?? '').replace('_', ' '))}</div>`,
      );
    }
    return section('Hidrologia · ANA + CEMADEN', rows.join(''));
  },

  ar({ ficha }) {
    const a = Array.isArray(ficha.ar) ? ficha.ar[0] : null;
    if (!a) return null;
    const aqi = Math.trunc(Number(a.aqi ?? 0));
    const cor = aqi <= 50 ? '#22c55e' : aqi <= 100 ? '#eab308' : aqi <= 150 ? '#f97316' : '#ef4444';
    return section(
      'Qualidade do ar · AQICN',
      `<div>AQI <b style="color:${cor}">${aqi}</b>` +
        `${a.dominant_pollutant ? ` <span class="fx-dim">· dominante ${esc(a.dominant_pollutant)}</span>` : ''}</div>`,
    );
  },

  incidentes({ ficha }) {
    const list = Array.isArray(ficha.incidentes) ? ficha.incidentes : [];
    if (!list.length) return null;
    return section(
      'Incidentes ativos · OODA',
      list
        .map(
          (i) =>
            `<div class="fx-warn">${esc(i.title ?? '')} <span class="fx-dim">· ${esc(i.severity ?? '')} · ${esc(i.status ?? '')}</span></div>`,
        )
        .join(''),
    );
  },

  /** Armazenagem (CONAB/SICARM): unidades e capacidade estática. */
  armazenagem({ camadas }) {
    const a = camadas?.blocos.arm;
    if (!a?.n) return null;
    const porKm2 = camadas.areaKm2 > 0 ? a.t / camadas.areaKm2 : null;
    return section('Armazenagem · CONAB',
      `<div>Armazéns: <b>${fmtN(a.n)}</b> · capacidade <b>${a.t >= 1e6 ? `${fmtN(a.t / 1e6, 1)} mi t` : `${fmtN(a.t / 1000, 1)} mil t`}</b></div>` +
      `<div class="fx-sub">cooperativas <b>${fmtN(a.coop ?? 0)}</b> · oficiais <b>${fmtN(a.pub ?? 0)}</b> · privados <b>${fmtN(a.n - (a.coop ?? 0) - (a.pub ?? 0))}</b>` +
      `${porKm2 !== null ? ` · <b>${fmtN(porKm2, 0)} t/km²</b> do território` : ''}</div>` +
      `<div class="fx-dim">${esc(camadas.fontes.arm)} · armazém de pessoa física só na contagem</div>`);
  },

  /** Irrigação por pivô central (ANA): área e regularização. */
  irrigacao({ camadas }) {
    const v = camadas?.blocos.piv;
    if (!v?.n) return null;
    return section('Irrigação por pivô · ANA',
      `<div>Pivôs centrais: <b>${fmtN(v.n)}</b> · <b>${fmtN(v.ha)} ha</b> irrigados</div>` +
      `<div class="fx-sub">com outorga vinculada: <b>${fmtN(v.out ?? 0)}</b> <span class="fx-dim">(${fmtPct(v.out ?? 0, v.n)})</span></div>` +
      `<div class="fx-dim">${esc(camadas.fontes.piv)}</div>`);
  },

  /** Umidade do solo agora e chuva prevista para os próximos meses. */
  agroclima({ camadas }) {
    if (!camadas?.umidade && !camadas?.chuva) return null;
    const rows = [];
    const u = camadas.umidade;
    if (u) {
      const seco = u.pctl < 30;
      rows.push(`<div>Umidade do solo (raiz): percentil <b class="${seco ? 'fx-down' : ''}">${fmtN(u.pctl, 0)}</b> ` +
        `<span class="fx-dim">(0 = mais seco, 100 = mais úmido)</span> · ${seco ? 'abaixo do normal' : u.pctl > 70 ? 'acima do normal' : 'perto do normal'}</div>`);
      rows.push(`<div class="fx-sub">área em seca (percentil &lt; 30): <b>${fmtN(u.pctSeco, 0)}%</b> · ${esc(camadas.umidadeData ?? '')}</div>`);
    }
    const c = camadas.chuva;
    if (c) {
      const up = c.anom >= 0;
      const meses = camadas.chuvaMeses.map((m) => `${m.slice(5)}/${m.slice(2, 4)}`).join(', ');
      rows.push(`<div>Chuva prevista (${esc(meses)}): <b class="${up ? 'fx-up' : 'fx-down'}">${up ? '+' : ''}${fmtN(c.anom, 0)}%</b> em relação à normal</div>`);
    }
    rows.push(`<div class="fx-dim">${esc(camadas.fontes.umi ?? '')} · ${esc(camadas.fontes.chuva ?? '')}</div>`);
    return section('Agroclima · umidade e previsão', rows.join(''));
  },

  /** Geração de energia: GD solar (total e rural), usinas e subestações. */
  energia({ camadas }) {
    const b = camadas?.blocos ?? {};
    if (!b.gd?.n && !b.usi?.n) return null;
    const rows = [];
    if (b.gd?.n) {
      rows.push(`<div>GD solar: <b>${fmtN(b.gd.n)}</b> sistemas · <b>${fmtN(b.gd.kw / 1000, 1)} MW</b></div>`);
      rows.push(`<div class="fx-sub">rurais: <b>${fmtN(b.gd.nR ?? 0)}</b> sistemas · <b>${fmtN((b.gd.kwR ?? 0) / 1000, 1)} MW</b> ` +
        `<span class="fx-dim">(${fmtPct(b.gd.kwR ?? 0, b.gd.kw)} da potência)</span></div>`);
    }
    if (b.usi?.n) {
      const NOMES = { uhe: 'Hidrelétricas', pch: 'PCH', cgh: 'CGH', ute: 'Térmicas', eol: 'Eólicas', aerogerador: 'Aerogeradores', ufv: 'Fotovoltaicas' };
      const linhas = Object.entries(b.usi).filter(([k, v]) => k.startsWith('kw_') && v > 0)
        .sort((x, y) => y[1] - x[1])
        .map(([k, v]) => ({ label: NOMES[k.slice(3)] ?? k.slice(3), curto: NOMES[k.slice(3)] ?? k.slice(3), color: '#fbbf24', n: Math.round(v / 1000) }));
      rows.push(`<div class="fx-sub" style="margin-top:6px">Usinas: <b>${fmtN(b.usi.n)}</b>${b.sub?.n ? ` · subestações <b>${fmtN(b.sub.n)}</b>` : ''} · potência por fonte (MW)</div>`);
      rows.push(barrasClasse(linhas));
    }
    rows.push(`<div class="fx-dim">${esc(camadas.fontes.gd ?? '')} · usinas: ${esc(camadas.fontes.usi ?? '')}, pelo ponto da usina</div>`);
    return section('Energia · geração', rows.join(''));
  },

  /** Torres de celular por tecnologia e alcance com sombra de relevo. */
  conectividade({ camadas, cobRelevo }) {
    const t = camadas?.blocos.tor;
    const rows = [];
    if (t?.n) {
      const por100 = camadas.areaKm2 > 0 ? (t.n / camadas.areaKm2) * 100 : null;
      rows.push(`<div>Torres de celular: <b>${fmtN(t.n)}</b>${por100 !== null ? ` · <b>${fmtN(por100, 1)}</b> por 100 km²` : ''}</div>`,
        `<div class="fx-sub">com 4G <b>${fmtN(t.g4 ?? 0)}</b> <span class="fx-dim">(${fmtPct(t.g4 ?? 0, t.n)})</span> · com 5G <b>${fmtN(t.g5 ?? 0)}</b></div>`,
        `<div class="fx-dim">${esc(camadas.fontes.tor ?? '')}</div>`);
    }
    const c = cobRelevo;
    if (c?.tec?.['4G']) {
      const g4 = c.tec['4G'];
      const sombra = Math.max(g4.nominal - g4.relevo, 0);
      const pct = (v) => `${fmtN(v, v < 10 ? 1 : 0)}%`;
      rows.push(`<div style="margin-top:6px">Área com 4G, considerando o relevo: <b>${pct(g4.relevo)}</b></div>`,
        `<div class="fx-sub">no raio nominal ${pct(g4.nominal)} · sombra de relevo <b>${pct(sombra)}</b> da área` +
        (c.pred4G !== null ? ` · predição das operadoras ${pct(c.pred4G)}` : '') + '</div>');
      const linhas = ['2G', '3G', '5G'].filter((k) => c.tec[k]?.nominal > 0)
        .map((k) => `${k} ${pct(c.tec[k].relevo)} <span class="fx-dim">(nominal ${pct(c.tec[k].nominal)})</span>`);
      if (linhas.length) rows.push(`<div class="fx-sub">${linhas.join(' · ')}</div>`);
      const pa = c.parametros ?? {};
      rows.push(`<div class="fx-dim">Estimativa por linha de visada no MDE de 12,5 m: antena ${fmtN(pa.antena_m ?? 0)} m, ` +
        `aparelho ${String(pa.receptor_m ?? 1.5).replace('.', ',')} m, folga de ${fmtN(pa.tolerancia_m ?? 0)} m calibrada nas predições das operadoras. ` +
        'Não é medição; torres de estados vizinhos não entram. Torres de jan/2024.</div>');
    }
    return rows.length ? section('Conectividade · torres e alcance', rows.join('')) : null;
  },

  /** Reforma agrária e povos e comunidades tradicionais (público prioritário da ATER). */
  comunidades({ camadas }) {
    const b = camadas?.blocos ?? {};
    const rows = [];
    if (b.ass?.n) rows.push(`<div>Assentamentos: <b>${fmtN(b.ass.n)}</b> · <b>${fmtN(b.ass.fam)}</b> famílias · <b>${fmtN(b.ass.ha)} ha</b></div>`);
    const outros = [
      b.qui?.n ? `territórios quilombolas <b>${fmtN(b.qui.n)}</b>` : '',
      b.fax?.n ? `faxinais <b>${fmtN(b.fax.n)}</b>` : '',
      b.ti?.n ? `terras indígenas <b>${fmtN(b.ti.n)}</b> (${fmtN(b.ti.ha)} ha no recorte)` : '',
    ].filter(Boolean);
    if (outros.length) rows.push(`<div class="fx-sub">${outros.join(' · ')}</div>`);
    if (!rows.length) return null;
    const fontes = ['ass', 'qui', 'fax', 'ti'].filter((k) => b[k]?.n).map((k) => camadas.fontes[k]).filter(Boolean);
    rows.push(`<div class="fx-dim">${fontes.map(esc).join(' · ')}</div>`);
    return section('Reforma agrária e povos tradicionais', rows.join(''));
  },

  /** Equipamentos da assistência social (SUAS). */
  suas({ camadas }) {
    const s = camadas?.blocos.suas;
    if (!s) return null;
    const NOMES = { cras: 'CRAS', creas: 'CREAS', cadunico: 'Postos do CadÚnico', pop: 'Centros POP', cozinha: 'Cozinhas comunitárias', banco: 'Bancos de alimentos', restaurante: 'Restaurantes populares' };
    const partes = Object.entries(s).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(NOMES[k] ?? k)} <b>${fmtN(n)}</b>`);
    return section('Assistência social · SUAS',
      `<div>${partes.join(' · ')}</div><div class="fx-dim">${esc(camadas.fontes.suas ?? '')}</div>`);
  },

  /** Prefeitos por partido (regional e estado), de municipios-info.json. */
  prefeitosPartido({ prefeitos }) {
    if (!prefeitos) return null;
    const linhas = prefeitos.porPartido.map(([partido, n]) => ({ label: partido, curto: partido, color: '#22d3ee', n }));
    const falta = prefeitos.semDado ? ` · ${fmtN(prefeitos.semDado)} sem dado` : '';
    return section('Prefeitos por partido · TSE',
      `<div>Prefeitos eleitos: <b>${fmtN(prefeitos.total)}</b> em <b>${fmtN(prefeitos.porPartido.length)}</b> partidos${falta}</div>` +
      barrasClasse(linhas) +
      '<div class="fx-dim">TSE, eleições municipais de 2024 (mandato 2025-2028), 1º e 2º turnos</div>');
  },

  /**
   * Câmara de Vereadores. Município: bancada por partido e a lista dos eleitos
   * com partido e votos. Regional e estado: só a bancada somada.
   */
  camara({ camara }) {
    if (!camara) return null;
    const bancada = camara.porPartido.map(([p, n]) => `${esc(p)} <b>${fmtN(n)}</b>`).join(' · ');
    const rows = [];
    if (camara.vereadores) {
      rows.push(`<div>Vereadores: <b>${fmtN(camara.total)}</b>${camara.vagas && camara.vagas !== camara.total ? ` de ${fmtN(camara.vagas)} cadeiras` : ''}</div>`);
      rows.push(`<div class="fx-sub">${bancada}</div>`);
      rows.push('<div class="fx-ver-lista">' + camara.vereadores.map((v) =>
        `<div class="fx-ver-row"><span class="fx-ver-nome" title="${esc(v.nome)}">${esc(v.nome)}</span>` +
        `<span class="fx-ver-par">${esc(v.partido)}</span><span class="fx-ver-vot">${fmtN(v.votos)} votos</span></div>`).join('') + '</div>');
    } else {
      rows.push(`<div>Vereadores eleitos: <b>${fmtN(camara.total)}</b> em <b>${fmtN(camara.municipios)}</b> câmaras</div>`);
      rows.push(`<div class="fx-sub">${bancada}</div>`);
    }
    rows.push(`<div class="fx-dim">${esc(camara.fonte)}. ${esc(camara.nota)}</div>`);
    return section('Câmara de Vereadores · TSE', rows.join(''));
  },

  /** Secretários do executivo: municipal (ordenadores no TCE-PR) ou estadual. */
  secretarios({ secretarios: s }) {
    if (!s) return null;
    const MESES = ['', 'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const linha = (rot, nome, extra = '') =>
      `<div class="fx-ver-row"><span class="fx-ver-nome" title="${esc(rot)}">${esc(rot)}</span>` +
      `<span class="fx-ver-par" style="flex:1 1 auto;text-align:right">${esc(nome)}</span>${extra}</div>`;
    if (s.tipo === 'estado') {
      const curto = (c) => c.replace(/^Secret[áa]ri[oa] de Estado d[aoe]s? /, '').replace(/^Chefe d[ae] /, '');
      return section('Secretários de Estado',
        `<div>Primeiro escalão: <b>${fmtN(s.lista.length)}</b> cargos</div>` +
        '<div class="fx-ver-lista">' + s.lista.map((x) => linha(curto(x.cargo), x.nome)).join('') + '</div>' +
        `<div class="fx-dim">${esc(s.fonte)}, consultado em ${esc(s.gerado ?? '')}. A equipe muda com a posse do novo governo em jan/2027.</div>`);
    }
    if (!s.lista?.length) {
      return section('Secretários municipais',
        `<div class="fx-dim">O município não separa as despesas por secretaria no TCE-PR (ou o prefeito ordena todas), então não há como listar os secretários por esta fonte. ${esc(s.fonte ?? '')}</div>`);
    }
    const curto = (t) => t.replace(/^Secretaria (Municipal )?(de |da |do |das |dos )?/i, '');
    return section('Secretários municipais',
      `<div>Secretarias com ordenador de despesa: <b>${fmtN(s.lista.length)}</b></div>` +
      '<div class="fx-ver-lista">' + s.lista.map((x) => linha(curto(x.secretaria), x.nome,
        `<span class="fx-ver-vot">${MESES[x.mes] ?? ''}</span>`)).join('') + '</div>' +
      `<div class="fx-dim">${esc(s.nota ?? '')} ${esc(s.fonte ?? '')}; mês = última competência em que ordenou despesa.</div>`);
  },

  noticias({ ficha }) {
    const list = Array.isArray(ficha.noticias) ? ficha.noticias : [];
    if (!list.length) return null;
    return section(
      'No noticiário',
      list
        .map(
          (n) =>
            `<div class="fx-news">• ${esc(n.title ?? '')} <span class="fx-dim">[${esc(n.source ?? '')}]</span></div>`,
        )
        .join(''),
    );
  },
};

// --- painel ---------------------------------------------------------------

function injectStyles() {
  if (document.getElementById('datageo-ficha-style')) return;
  const style = document.createElement('style');
  style.id = 'datageo-ficha-style';
  style.textContent = `
    #datageo-ficha {
      position: fixed;
      top: 90px;
      right: 16px;
      bottom: 110px;
      width: var(--fx-largura, 360px);
      max-width: calc(100vw - 32px);
      display: none;
      flex-direction: column;
      background: rgba(3, 10, 18, 0.94);
      border: 1px solid rgba(34, 211, 238, 0.35);
      border-radius: 10px;
      font-family: 'JetBrains Mono', monospace;
      color: #cbd5e1;
      /* Acima dos paineis da esquerda (z=100) e abaixo do dock (z=145):
         a ficha e quase-modal e nao pode ficar soterrada no celular. */
      z-index: 120;
      overflow: hidden;
    }
    #datageo-ficha.open { display: flex; }
    #datageo-ficha .fx-header {
      padding: 12px 14px 10px;
      border-bottom: 1px solid rgba(34, 211, 238, 0.2);
    }
    #datageo-ficha .fx-nome { color: #22d3ee; font-size: 15px; font-weight: 700; letter-spacing: 0.08em; }
    #datageo-ficha .fx-meta { color: #64748b; font-size: 10px; margin-top: 3px; }
    #datageo-ficha .fx-resumo { margin-top: 6px; display: grid; gap: 2px; font-size: 11px; color: #94a3b8; }
    #datageo-ficha .fx-resumo:empty { display: none; }
    #datageo-ficha .fx-resumo b { color: #e2e8f0; font-weight: 600; }
    #datageo-ficha .fx-header { position: relative; z-index: 2; }
    #datageo-ficha .fx-chefe { white-space: nowrap; }
    #datageo-ficha .fx-contato { position: relative; outline: none; }
    #datageo-ficha .fx-contato .fx-link { cursor: help; }
    #datageo-ficha .fx-contato-tip {
      display: none; position: absolute; left: 0; top: calc(100% + 4px); z-index: 20;
      width: max-content; max-width: min(300px, 80vw); padding: 8px 10px;
      background: #0b1220; border: 1px solid rgba(34, 211, 238, 0.35); border-radius: 4px;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5); font-size: 11px; line-height: 1.45; color: #cbd5e1;
      white-space: normal;
    }
    #datageo-ficha .fx-contato-tip > * { display: block; }
    #datageo-ficha .fx-contato-tip a { color: var(--accent, #22d3ee); }
    #datageo-ficha .fx-tip-fonte { margin-top: 4px; font-size: 10px; }
    #datageo-ficha .fx-contato:hover .fx-contato-tip,
    #datageo-ficha .fx-contato:focus-within .fx-contato-tip { display: block; }
    /* z-index acima do .fx-header (z 2, por causa do tooltip das chefias):
       sem isso o cabeçalho cobria o ✕ e o VIGIAR e o clique não fechava. */
    #datageo-ficha .fx-close, #datageo-ficha .fx-watch { z-index: 3; }
    #datageo-ficha .fx-close {
      position: absolute; top: 8px; right: 10px;
      background: none; border: none; color: #64748b; font-size: 16px; cursor: pointer;
    }
    #datageo-ficha .fx-close:hover { color: #22d3ee; }
    #datageo-ficha .fx-header { padding-right: 116px; }
    #datageo-ficha .fx-watch {
      position: absolute; top: 10px; right: 36px;
      background: rgba(3, 10, 18, 0.85); border: 1px solid rgba(34, 211, 238, 0.3); border-radius: 6px;
      color: #22d3ee; font-family: inherit; font-size: 9px; letter-spacing: 0.12em;
      padding: 3px 8px; cursor: pointer;
    }
    #datageo-ficha .fx-watch:hover { border-color: rgba(34, 211, 238, 0.6); }
    #datageo-ficha .fx-watch[aria-pressed="true"] { color: #f59e0b; border-color: rgba(245, 158, 11, 0.55); }
    #datageo-ficha .fx-watch[hidden] { display: none; }
    #datageo-ficha .fx-body { flex: 1; overflow-y: auto; padding: 4px 14px 12px; font-size: 11px; line-height: 1.55; container-type: inline-size; }
    /* Alça de largura na borda esquerda (fichaLargura.js). */
    #datageo-ficha .fx-resize {
      position: absolute; left: 0; top: 0; bottom: 0; width: 7px; z-index: 5;
      cursor: ew-resize; touch-action: none; background: transparent; border: 0; padding: 0;
    }
    #datageo-ficha .fx-resize::after {
      content: ''; position: absolute; left: 2px; top: 50%; width: 3px; height: 44px; margin-top: -22px;
      border-radius: 2px; background: rgba(34, 211, 238, 0.35);
    }
    #datageo-ficha .fx-resize:hover::after, #datageo-ficha .fx-resize:focus-visible::after,
    #datageo-ficha.is-resizing .fx-resize::after { background: #22d3ee; }
    #datageo-ficha .fx-resize:focus-visible { outline: none; }
    #datageo-ficha.is-resizing { user-select: none; }
    #datageo-ficha .fx-ferramentas { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
    #datageo-ficha .fx-larguras { display: inline-flex; gap: 2px; }
    #datageo-ficha .fx-ferramentas button {
      background: rgba(3, 10, 18, 0.85); border: 1px solid rgba(34, 211, 238, 0.22); border-radius: 4px;
      color: #64748b; font-family: inherit; font-size: 9px; letter-spacing: 0.1em; text-transform: uppercase;
      padding: 2px 7px; cursor: pointer;
    }
    #datageo-ficha .fx-ferramentas button:hover { color: #22d3ee; border-color: rgba(34, 211, 238, 0.5); }
    #datageo-ficha .fx-ferramentas button[aria-pressed="true"] { color: #22d3ee; border-color: rgba(34, 211, 238, 0.7); }
    /* Ficha larga: as seções de cada grupo viram grade (painel de BI). */
    @container (min-width: 600px) {
      #datageo-ficha .fx-grupo:not([hidden]) {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 0 18px; align-items: start;
        grid-auto-flow: row dense;
      }
      /* Seção muito mais alta que as vizinhas: linha inteira, conteúdo em colunas. */
      #datageo-ficha .fx-grupo > .fx-section.fx-larga { grid-column: 1 / -1; }
      #datageo-ficha .fx-section.fx-larga > .fx-secao-corpo { column-width: 300px; column-gap: 28px; column-rule: 1px solid rgba(103, 232, 249, 0.08); }
      #datageo-ficha .fx-section.fx-larga > .fx-secao-corpo > * { break-inside: avoid; }
      #datageo-ficha .fx-grupo > .fx-section { margin-top: 10px; padding: 8px 10px; background: rgba(15, 23, 42, 0.45); border-radius: 6px; }
      #datageo-ficha .fx-grupo > .fx-section:first-child { margin-top: 10px; }
      #datageo-ficha .fx-vbp-serie { height: 80px; }
    }
    @container (min-width: 1100px) {
      #datageo-ficha .fx-body { font-size: 12px; }
      #datageo-ficha .fx-grupo:not([hidden]) { grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
    }
    #datageo-ficha .fx-section { margin-top: 12px; }
    /* Grupos recolhiveis: mesmo desenho dos headers do painel de camadas. */
    #datageo-ficha .fx-grupo-header {
      display: flex; align-items: center; gap: 6px; width: 100%;
      margin: 14px 0 0; padding: 6px 8px;
      font-family: inherit; font-size: 10px; font-weight: 600; letter-spacing: 0.18em; text-transform: uppercase;
      text-align: left; color: #67e8f9; background: rgba(103, 232, 249, 0.04);
      border: 0; border-bottom: 1px solid rgba(103, 232, 249, 0.3); border-radius: 6px 6px 0 0; cursor: pointer;
    }
    #datageo-ficha .fx-grupo-header:first-child { margin-top: 8px; }
    #datageo-ficha .fx-grupo-header:hover { background: rgba(103, 232, 249, 0.1); }
    #datageo-ficha .fx-grupo-header:focus-visible { outline: 1px solid #67e8f9; outline-offset: 1px; }
    #datageo-ficha .fx-grupo-header::before {
      content: ''; width: 0; height: 0; flex: none; margin-right: 2px;
      border: 4px solid transparent; border-left: 5px solid currentColor; border-right: 0;
      transition: transform 0.15s;
    }
    #datageo-ficha .fx-grupo-header.is-open::before { transform: rotate(90deg); }
    #datageo-ficha .fx-grupo-header:not(.is-open) { color: rgba(103, 232, 249, 0.6); }
    #datageo-ficha .fx-grupo-label { flex: 1 1 auto; min-width: 0; }
    #datageo-ficha .fx-grupo-count {
      font-size: 9px; letter-spacing: 0.08em; color: #94a3b8;
      padding: 1px 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.06);
    }
    #datageo-ficha .fx-grupo[hidden] { display: none; }
    #datageo-ficha .fx-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    #datageo-ficha .fx-grupo > .fx-section:first-child { margin-top: 8px; }
    #datageo-ficha .fx-section h3 {
      color: #7dd3fc; font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase;
      border-bottom: 1px dashed rgba(125, 211, 252, 0.25); padding-bottom: 3px; margin-bottom: 6px;
    }
    /* Título da seção também recolhe (seta menor que a do grupo). */
    #datageo-ficha .fx-secao-header {
      display: flex; align-items: center; gap: 5px; width: 100%; padding: 0;
      font: inherit; letter-spacing: inherit; text-transform: inherit; text-align: left;
      color: inherit; background: none; border: 0; cursor: pointer;
    }
    #datageo-ficha .fx-secao-header::before {
      content: ''; width: 0; height: 0; flex: none;
      border: 3px solid transparent; border-left: 4px solid currentColor; border-right: 0;
      transform: rotate(90deg); transition: transform 0.15s;
    }
    #datageo-ficha .fx-section.is-collapsed .fx-secao-header::before { transform: none; }
    #datageo-ficha .fx-section.is-collapsed h3 { color: rgba(125, 211, 252, 0.6); margin-bottom: 0; }
    #datageo-ficha .fx-secao-header:hover { color: #e0f2fe; }
    #datageo-ficha .fx-secao-header:focus-visible { outline: 1px solid #67e8f9; outline-offset: 2px; }
    #datageo-ficha .fx-secao-corpo[hidden] { display: none; }
    #datageo-ficha .fx-up { color: #22c55e; }
    #datageo-ficha .fx-down { color: #ef4444; }
    #datageo-ficha .fx-dim { color: #64748b; }
    #datageo-ficha .fx-warn { color: #fbbf24; }
    #datageo-ficha .fx-sub { color: #94a3b8; margin-top: 6px; }
    #datageo-ficha .fx-news { margin-bottom: 4px; }
    #datageo-ficha .fx-bar-row { display: flex; align-items: center; gap: 6px; margin: 3px 0; }
    #datageo-ficha .fx-bar-label { flex: 0 0 76px; color: #94a3b8; }
    #datageo-ficha .fx-bar-track { flex: 1; height: 6px; background: rgba(148,163,184,0.15); border-radius: 3px; overflow: hidden; }
    #datageo-ficha .fx-bar-fill { display: block; height: 100%; border-radius: 3px; }
    #datageo-ficha .fx-bar-val { flex: 0 0 26px; text-align: right; color: #94a3b8; }
    #datageo-ficha .fx-bar-label-wide { flex: 0 0 118px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #datageo-ficha .fx-bar-val-wide { flex: 0 0 74px; white-space: nowrap; }
    #datageo-ficha .fx-ver-lista { margin-top: 6px; }
    #datageo-ficha .fx-vbp-serie { display: flex; align-items: flex-end; gap: 3px; height: 56px; margin: 4px 0 6px; }
    #datageo-ficha .fx-vbp-col { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; }
    #datageo-ficha .fx-vbp-trilho { flex: 1; display: flex; align-items: flex-end; }
    #datageo-ficha .fx-vbp-bar { display: block; width: 100%; background: rgba(34,211,238,0.45); border-radius: 2px 2px 0 0; }
    #datageo-ficha .fx-vbp-bar.is-ultimo { background: #22d3ee; }
    #datageo-ficha .fx-vbp-ano { font-size: 9px; color: #64748b; text-align: center; line-height: 12px; }
    #datageo-ficha .fx-ver-row { display: flex; gap: 6px; padding: 2px 0; border-bottom: 1px solid rgba(148,163,184,0.08); }
    #datageo-ficha .fx-ver-nome { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #datageo-ficha .fx-ver-par { flex: 0 0 84px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #datageo-ficha .fx-ver-vot { flex: 0 0 74px; text-align: right; color: #94a3b8; white-space: nowrap; }
    #datageo-ficha .fx-irtc { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; flex-wrap: wrap; }
    #datageo-ficha .fx-irtc-score { font-size: 26px; font-weight: 700; }
    #datageo-ficha .fx-irtc-nivel { font-size: 12px; letter-spacing: 0.15em; }
    #datageo-ficha .fx-spark { display: flex; align-items: flex-end; gap: 3px; height: 28px; margin: 6px 0; }
    #datageo-ficha .fx-spark-bar { width: 12px; background: #f472b6; border-radius: 2px 2px 0 0; opacity: 0.85; }
    #datageo-ficha .fx-spark-dense { gap: 1px; }
    #datageo-ficha .fx-spark-thin { width: auto; flex: 1; border-radius: 1px 1px 0 0; }
    /* Distribuicao fundiaria: duas barras EMPILHADAS por classe (imoveis em
       cima, area embaixo). Empilhar em vez de duas linhas separadas mantem as
       5 classes legiveis num cartao de 360px, e a posicao (cima/baixo) carrega
       a distincao junto com a cor, para nao depender so de matiz. */
    #datageo-ficha .fx-car-row { display: flex; align-items: center; gap: 6px; margin: 4px 0; }
    #datageo-ficha .fx-car-label { flex: 0 0 62px; color: #94a3b8; white-space: nowrap; }
    #datageo-ficha .fx-car-bars { flex: 1; display: flex; flex-direction: column; gap: 2px; }
    #datageo-ficha .fx-car-track { height: 5px; background: rgba(148,163,184,0.15); border-radius: 3px; overflow: hidden; }
    #datageo-ficha .fx-car-fill { display: block; height: 100%; border-radius: 3px; }
    #datageo-ficha .fx-car-val { flex: 0 0 66px; text-align: right; color: #94a3b8; white-space: nowrap; }
    #datageo-ficha .fx-car-legenda { color: #64748b; margin: 2px 0 6px; }
    #datageo-ficha .fx-car-chave { display: inline-block; width: 16px; height: 5px; border-radius: 3px; vertical-align: middle; margin-right: 3px; }
    #datageo-ficha .fx-fontes { padding: 8px 14px; border-top: 1px solid rgba(34,211,238,0.2); color: #475569; font-size: 9px; letter-spacing: 0.04em; }
    #datageo-ficha .fx-loading { padding: 20px 14px; color: #64748b; }
    /* Celular: ficha em tela quase cheia (o cartao de 360px estourava). */
    @media (max-width: 700px) {
      #datageo-ficha {
        top: 64px;
        right: 8px;
        left: 8px;
        bottom: 76px;
        width: auto;
        font-size: 13px;
      }
      #datageo-ficha .fx-body { font-size: 12px; }
      #datageo-ficha .fx-grupo-header { min-height: 36px; font-size: 11px; }
      #datageo-ficha .fx-secao-header { min-height: 32px; }
      #datageo-ficha .fx-close { font-size: 20px; padding: 6px; }
      #datageo-ficha .fx-watch { right: 50px; top: 12px; }
      #datageo-ficha .fx-resize, #datageo-ficha .fx-larguras { display: none; }
    }
  `;
  document.head.appendChild(style);
}

let _panel = null;
let _requestSeq = 0;

// --- grupos recolhiveis (mesmo gesto do painel de camadas) -----------------

// Tudo começa fechado; vale a última escolha. Chaves v2: as escolhas salvas
// quando o padrão era aberto foram descartadas (todos reabrem fechados).
const GRUPOS_KEY = 'dgp:ficha-grupos-abertos:v2';
// Seções dentro do grupo, pela chave do builder.
const SECOES_KEY = 'dgp:ficha-secoes-abertas:v2';
try {
  localStorage.removeItem('dgp:ficha-grupos-abertos');
  localStorage.removeItem('dgp:ficha-secoes-abertas');
} catch { /* sem storage */ }

/** Escolhas do usuario ({id: aberto}); grupo/seção sem escolha segue o padrao. */
function lerEscolhas(chave) {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave) ?? 'null');
    return salvo && typeof salvo === 'object' && !Array.isArray(salvo) ? salvo : {};
  } catch {
    return {};
  }
}

function grupoHtml(g) {
  const n = g.secoes.length;
  return `<button type="button" class="fx-grupo-header${g.aberto ? ' is-open' : ''}" data-grupo="${esc(g.id)}" ` +
    `aria-expanded="${g.aberto}" aria-controls="fx-grupo-${esc(g.id)}">` +
    `<span class="fx-grupo-label">${esc(g.titulo)}</span>` +
    `<span class="fx-grupo-count" aria-hidden="true">${n}</span>` +
    `<span class="fx-sr">, ${n} ${n === 1 ? 'seção' : 'seções'}</span></button>` +
    `<div class="fx-grupo" id="fx-grupo-${esc(g.id)}" data-grupo="${esc(g.id)}"${g.aberto ? '' : ' hidden'}>${g.secoes.join('')}</div>`;
}

function alternarGrupo(header) {
  const id = header.dataset.grupo;
  const corpo = [...header.parentElement.querySelectorAll('.fx-grupo')].find((d) => d.dataset.grupo === id);
  const abrir = header.getAttribute('aria-expanded') !== 'true';
  header.setAttribute('aria-expanded', String(abrir));
  header.classList.toggle('is-open', abrir);
  if (corpo) corpo.hidden = !abrir;
  salvarEscolha(GRUPOS_KEY, id, abrir);
}

function salvarEscolha(chave, id, aberto) {
  try {
    localStorage.setItem(chave, JSON.stringify({ ...lerEscolhas(chave), [id]: aberto }));
  } catch { /* sem storage (modo privado): vale so nesta ficha */ }
}

function alternarSecao(botao) {
  const secao = botao.closest('.fx-section');
  const abrir = botao.getAttribute('aria-expanded') !== 'true';
  botao.setAttribute('aria-expanded', String(abrir));
  secao.classList.toggle('is-collapsed', !abrir);
  const corpo = secao.querySelector(':scope > .fx-secao-corpo');
  if (corpo) corpo.hidden = !abrir;
  salvarEscolha(SECOES_KEY, secao.dataset.secao, abrir);
}

/** Abre ou fecha todos os grupos e seções da ficha atual (e guarda a escolha). */
function abrirTudo(abrir) {
  const body = _panel?.querySelector('.fx-body');
  if (!body) return;
  body.querySelectorAll('.fx-grupo-header').forEach((h) => {
    if ((h.getAttribute('aria-expanded') === 'true') !== abrir) alternarGrupo(h);
  });
  body.querySelectorAll('.fx-secao-header').forEach((h) => {
    if ((h.getAttribute('aria-expanded') === 'true') !== abrir) alternarSecao(h);
  });
}

function ensurePanel() {
  injectStyles();
  if (_panel) return _panel;
  _panel = document.createElement('aside');
  _panel.id = 'datageo-ficha';
  _panel.innerHTML = `
    <button class="fx-close" title="Fechar (Esc)">✕</button>
    <button class="fx-watch" type="button" aria-pressed="false" hidden>VIGIAR</button>
    <button class="fx-resize" type="button" role="separator" aria-orientation="vertical" aria-valuemin="320"
      aria-label="Largura da ficha: arraste, ou use as setas (Home: máxima, End: mínima; duplo clique volta ao padrão)"></button>
    <div class="fx-header"><div class="fx-nome"></div><div class="fx-meta"></div><div class="fx-resumo"></div>
      <div class="fx-ferramentas">
        <span class="fx-larguras" role="group" aria-label="Largura da ficha">
          <button type="button" data-largura="compacta" aria-pressed="false">Compacta</button>
          <button type="button" data-largura="ampla" aria-pressed="false">Ampla</button>
          <button type="button" data-largura="painel" aria-pressed="false">Painel</button>
        </span>
        <button type="button" class="fx-tudo" data-abrir="true">Abrir tudo</button>
        <button type="button" class="fx-tudo" data-abrir="false">Fechar tudo</button>
      </div></div>
    <div class="fx-body"></div>
    <div class="fx-fontes">SEAB/DERAL · IBGE · SINESP · TSE 2024 · InfoDengue · FIRMS · INMET · BR-DWGD · ANA · CEMADEN · AQICN · INCRA · SICAR/SFB · MDA · MDS · IAT · IDR · SISAGUA · INPE · IPARDES (BDEweb) · ADAPAR · DataGeo PR</div>
  `;
  document.body.appendChild(_panel);
  _panel.querySelector('.fx-close').addEventListener('click', closeFicha);
  _panel.querySelector('.fx-body').addEventListener('click', (e) => {
    const header = e.target.closest?.('.fx-grupo-header');
    if (header) alternarGrupo(header);
    const secao = e.target.closest?.('.fx-secao-header');
    if (secao) alternarSecao(secao);
    if (header || secao) redistribuir();
  });
  const redistribuir = ligarDistribuicao(_panel.querySelector('.fx-body'));
  _panel.querySelector('.fx-watch').addEventListener('click', toggleWatch);
  ligarLargura(_panel);
  _panel.querySelectorAll('.fx-tudo').forEach((b) => b.addEventListener('click', () => { abrirTudo(b.dataset.abrir === 'true'); redistribuir(); }));
  // A lista de vigiados pode mudar pelo painel VIGILÂNCIA (botão ✕).
  window.addEventListener('dgp:area-watch-changed', syncWatchButton);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeFicha();
  });
  return _panel;
}

// --- VIGIAR / VIGIANDO (window.__dgpAreaWatch, montado pelo orquestrador) ---

let _current = null;

function syncWatchButton() {
  const btn = _panel?.querySelector('.fx-watch');
  if (!btn) return;
  const watcher = window.__dgpAreaWatch;
  btn.hidden = !watcher || !_current;
  if (btn.hidden) return;
  const watching = Boolean(watcher.isWatched?.(_current.ibge));
  btn.textContent = watching ? 'VIGIANDO' : 'VIGIAR';
  btn.setAttribute('aria-pressed', String(watching));
  btn.title = watching
    ? 'Parar de vigiar este município'
    : 'Vigiar focos, alertas CEMADEN e incidentes deste município';
}

function toggleWatch() {
  const watcher = window.__dgpAreaWatch;
  if (!watcher || !_current) return;
  const { ibge, nome } = _current;
  if (watcher.isWatched?.(ibge)) {
    watcher.unwatch?.(ibge);
  } else {
    const result = watcher.watchMunicipio?.(ibge, nome);
    if (result && !result.ok && result.reason === 'limit') {
      const btn = _panel.querySelector('.fx-watch');
      btn.title = 'Limite de 10 municípios vigiados; remova um no painel VIGILÂNCIA';
    }
  }
  syncWatchButton();
}

/**
 * Nome do evento que anuncia qual municipio esta SELECIONADO agora — o da
 * ficha aberta, venha ela de um clique no mapa ou da busca por nome. O
 * `detail` e `{ibge, nome}` ou null quando a ficha fecha.
 *
 * E um CustomEvent no `document` de proposito: a ficha nao conhece a barra de
 * acoes nem as camadas, e um barramento proprio para um unico assinante seria
 * mais codigo do que a plataforma ja da de graca.
 */
export const MUNICIPIO_SELECIONADO_EVENT = 'datageo:municipio-selecionado';

function anunciarSelecao() {
  document.dispatchEvent(new CustomEvent(MUNICIPIO_SELECIONADO_EVENT, {
    detail: _current ? { ...(_current) } : null,
  }));
}

/**
 * Municipio da ficha aberta, ou null. E a resposta canonica a "qual municipio
 * esta selecionado".
 * @returns {{ibge: string, nome: string}|null}
 */
export function getMunicipioSelecionado() {
  return _current ? { ...(_current) } : null;
}

export function closeFicha() {
  if (_panel) _panel.classList.remove('open');
  if (!_current) return;
  _current = null;
  syncWatchButton();
  anunciarSelecao();
}

/**
 * Abre a ficha do municipio. `info` e a entrada de municipios-info.json
 * (prefeito/VBP/cadeias) que a camada ja tem em memoria.
 */
async function renderSecoes(panel, seq, carregar) {
  panel.querySelector('.fx-body').innerHTML =
    '<div class="fx-loading">Consultando as bases do DataGeo…</div>';
  try {
    const dados = await carregar();
    if (seq !== _requestSeq) return; // outro municipio/regiao foi clicado no meio
    const secoes = Object.entries(SECTIONS).map(([nome, build]) => {
      try {
        return { nome, html: build(dados) };
      } catch (err) {
        console.warn('[DataGeo:ficha] secao falhou:', err);
        return { nome, html: null };
      }
    }).filter((s) => s.html);
    const abertas = lerEscolhas(SECOES_KEY);
    const recolhiveis = secoes.map((s) => ({ ...s, html: secaoRecolhivel(s.nome, s.html, aberto(abertas, s.nome)) }));
    const html = agruparSecoes(recolhiveis, lerEscolhas(GRUPOS_KEY)).map(grupoHtml).join('');
    panel.querySelector('.fx-body').innerHTML =
      html || '<div class="fx-loading">Sem dados quantificáveis para este recorte.</div>';
  } catch (err) {
    if (seq !== _requestSeq) return;
    panel.querySelector('.fx-body').innerHTML =
      `<div class="fx-loading">Falha ao consultar as bases: ${esc(err?.message)}</div>`;
  }
}

/** Valor de contato: e-mail vira mailto; o resto, texto. */
const valorContato = (k, v) => (/e-mail/i.test(k) && /^[^\s@]+@[^\s@]+$/.test(v)
  ? `<a href="mailto:${esc(v)}">${esc(v)}</a>` : esc(v));

/**
 * Nome do chefe. Com contato, fica destacado (como o extensionista com grupo)
 * e o tooltip mostra o escritório; sem contato, só o nome.
 */
function chefeHtml(c) {
  if (!c.contato.length) return `<b>${esc(c.nome)}</b>`;
  const linhas = c.contato.map(([k, v]) => `<span class="fx-tip-row"><span class="fx-dim">${esc(k)}</span> ${valorContato(k, v)}</span>`).join('');
  return `<span class="fx-contato" tabindex="0"><span class="fx-link">${esc(c.nome)}</span>` +
    `<span class="fx-contato-tip" role="tooltip"><b>${esc(c.escritorio)}</b><span class="fx-dim">${esc(c.cargo)}</span>` +
    `${linhas}<span class="fx-dim fx-tip-fonte">Fonte: ${esc(c.fonte)}</span></span></span>`;
}

/** Linhas de linhasCabecalho no topo da ficha; [] limpa. */
function mostrarResumo(panel, linhas) {
  panel.querySelector('.fx-resumo').innerHTML = linhas.map((l) =>
    `<div>${esc(l.rotulo)}: <b>${esc(l.valor)}</b>${l.chefe ? ` <span class="fx-dim">·</span> <span class="fx-chefe">Chefe: ${chefeHtml(l.chefe)}</span>` : ''}</div>`).join('');
}

export async function openFicha({ ibge, nome, info }) {
  registrar('ficha_municipio', ibge, { nome });
  const panel = ensurePanel();
  const seq = ++_requestSeq;
  panel.classList.add('open');
  _current = { ibge: String(ibge), nome };
  syncWatchButton();
  anunciarSelecao();
  panel.querySelector('.fx-nome').textContent = nome;
  panel.querySelector('.fx-meta').textContent = `IBGE ${ibge}`;
  mostrarResumo(panel, linhasCabecalho({ ibge, info }));
  // Regionais e chefias vêm de arquivos com cache: o topo completa sem
  // esperar as consultas do Supabase. Nenhum desses loaders lança.
  void Promise.all([getIndicadores([ibge]), getGerentes(), getChefiasOrgaos(), getUnidadesIdr()])
    .then(([ind, gerentes, chefias, unidades]) => {
      if (seq === _requestSeq) mostrarResumo(panel, linhasCabecalho({ ibge, info, ind, gerentes, chefias, unidades }));
    });

  // Clima historico, estrutura fundiaria, indicadores e modulos fiscais sao
  // arquivos estaticos: em paralelo com o Supabase, e sem poder derrubar a
  // ficha (nenhum deles lanca).
  await renderSecoes(panel, seq, async () => {
    const [ficha, climaHist, car, ind, mod, ext, sus, ps, gerentes, out, lic, caf, fontes, getec, fis, otto, adp, urs, coletores, vig, inpe, posVbp, ipd, camara, vbpSerie, camadas, cobRelevo, secretarios] = await Promise.all([
      fetchMunicipioFicha(ibge, nome),
      getClimaMunicipio(ibge),
      getCarMunicipio(ibge),
      getIndicadores([ibge]),
      getModulosFiscais([ibge]),
      getExtensionistas(nome),
      getSusaf([ibge]),
      getProtecaoSocial([ibge]),
      getGerentes(),
      getOutorgasMunicipios([ibge]),
      getLicencasMunicipios([ibge]),
      getCaf([ibge]),
      getFontes([ibge]),
      getGetec([ibge]),
      getAspectosFisicos([ibge]),
      getOttobacias([ibge]),
      getExploracoesMunicipios([ibge]),
      getUrsGetec([ibge]),
      getColetores([ibge]),
      getVigiagua([ibge]),
      getQueimadasInpe([ibge]),
      getPosicaoVbp(ibge),
      getIpardes([ibge]),
      getCamaras([ibge]),
      getVbpSerie([ibge]),
      getResumosCamadas([ibge]),
      getCoberturaRelevo([ibge]),
      getSecretarios([ibge]),
    ]);
    return { camadas, cobRelevo, secretarios, vbpSerie, camara, ipd, posVbp, ficha, info, climaHist, car, ind, mod, ext, sus, ps, gerentes, out, lic, caf, fontes, getec, fis, otto, adp, urs, coletores, vig, inpe };
  });
}

// --- ficha regional (regionais do IDR) ------------------------------------

let _infoPromessa = null;
function loadMunicipiosInfo() {
  _infoPromessa ??= fetch('/data/municipios-info.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .catch((err) => {
      console.warn('[DataGeo:ficha] municipios-info indisponível:', err?.message);
      _infoPromessa = null; // falha não fica em cache
      return null;
    });
  return _infoPromessa;
}

/**
 * Posição do município no VBP e no VBP/ha (regional e estado). A regional vem
 * do bucket privado: sem ele, só o estado. Nunca lança.
 */
async function getPosicaoVbp(ibge) {
  try {
    const [info, ind] = await Promise.all([
      loadMunicipiosInfo(),
      loadIndicadores().catch(() => null),
    ]);
    const regionais = Object.fromEntries(Object.entries(ind?.municipios ?? {})
      .map(([c, it]) => [c, Array.isArray(it?.regional) ? it.regional[0] : it?.regional])
      .filter(([, r]) => r));
    return posicaoVbp(info?.municipios, regionais, ibge);
  } catch (err) {
    console.warn('[DataGeo:ficha] posição do VBP indisponível:', err?.message);
    return null;
  }
}

/** VBP e area somados; produtos/prefeito nao somam e ficam de fora. */
async function infoAgregada(ibges) {
  const m = (await loadMunicipiosInfo())?.municipios ?? {};
  const itens = ibges.map((c) => m[c]).filter((it) => it?.vbp);
  if (!itens.length) return null;
  const { anoA, anoB } = itens[0].vbp;
  const valA = itens.reduce((a, it) => a + it.vbp.valA, 0);
  const valB = itens.reduce((a, it) => a + it.vbp.valB, 0);
  const areaKm2 = itens.reduce((a, it) => a + (Number(it.areaKm2) || 0), 0);
  const delta = (a, b) => Math.round(((b - a) / a) * 1000) / 10;
  const vbp = { anoA, anoB, valA, valB, deltaPct: delta(valA, valB) };
  const ha = areaKm2 * 100;
  const vbpHa = ha > 0 ? { anoA, anoB, valA: valA / ha, valB: valB / ha, deltaPct: vbp.deltaPct } : null;
  return { vbp, vbpHa, areaKm2, ...somarPopulacao(ibges.map((c) => m[c]).filter(Boolean)) };
}

/**
 * Ficha de um recorte com varios municipios (regional do IDR): as secoes que
 * somam (territorio, economia, estrutura fundiaria). As de tempo real do
 * Supabase sao por municipio e ficam de fora.
 */
export async function openFichaRegiao({ nome, meta, ibges }) {
  registrar('ficha_regiao', nome, { meta });
  const panel = ensurePanel();
  const seq = ++_requestSeq;
  panel.classList.add('open');
  if (_current) {
    _current = null;
    anunciarSelecao();
  }
  syncWatchButton();
  panel.querySelector('.fx-nome').textContent = nome;
  panel.querySelector('.fx-meta').textContent = meta;
  mostrarResumo(panel, []);
  await renderSecoes(panel, seq, async () => {
    const [ind, car, info, mod, sus, ps, gerentes, out, lic, caf, fontes, getec, fis, otto, adp, urs, coletores, vig, inpe, ipd, camara, infoMun, vbpSerie, camadas, cobRelevo, secretarios] = await Promise.all([
      getIndicadores(ibges),
      getCarAgregado(ibges),
      infoAgregada(ibges),
      getModulosFiscais(ibges),
      getSusaf(ibges),
      getProtecaoSocial(ibges),
      getGerentes(),
      getOutorgasMunicipios(ibges),
      getLicencasMunicipios(ibges),
      getCaf(ibges),
      getFontes(ibges),
      getGetec(ibges),
      getAspectosFisicos(ibges),
      getOttobacias(ibges),
      getExploracoesMunicipios(ibges),
      getUrsGetec(ibges),
      getColetores(ibges),
      getVigiagua(ibges),
      getQueimadasInpe(ibges),
      getIpardes(ibges),
      getCamaras(ibges),
      loadMunicipiosInfo(),
      getVbpSerie(ibges),
      getResumosCamadas(ibges),
      getCoberturaRelevo(ibges),
      getSecretarios(ibges),
    ]);
    const prefeitos = prefeitosPorPartido(infoMun?.municipios, ibges);
    return { camadas, cobRelevo, secretarios, vbpSerie, prefeitos, camara, ipd, ficha: {}, info, car, ind, mod, sus, ps, gerentes, out, lic, caf, fontes, getec, fis, otto, adp, urs, coletores, vig, inpe };
  });
}

/**
 * Ficha do estado: a regional com os 399 municípios (botão "Voltar à visão do
 * Paraná"). Só com sessão do DataGeo; sem ela, o botão só move a câmera.
 */
export async function openFichaEstado() {
  if (!(await temSessao().catch(() => false))) return;
  const ibges = Object.keys((await loadMunicipiosInfo())?.municipios ?? {});
  if (!ibges.length) return;
  await openFichaRegiao({ nome: 'Paraná', meta: `Estado · ${ibges.length} municípios`, ibges });
}

/**
 * Painel da ficha com conteúdo próprio (cadastro de uma família do CAF):
 * `carregar()` devolve o HTML do corpo.
 */
export async function openPainel({ nome, meta, carregar, aoMontar = null }) {
  registrar('registro_aberto', meta, { nome }); // cadastro individual (CAF, CAF PJ...): trilha de auditoria
  const panel = ensurePanel();
  const seq = ++_requestSeq;
  panel.classList.add('open');
  if (_current) {
    _current = null;
    anunciarSelecao();
  }
  syncWatchButton();
  panel.querySelector('.fx-nome').textContent = nome;
  panel.querySelector('.fx-meta').textContent = meta;
  mostrarResumo(panel, []);
  const body = panel.querySelector('.fx-body');
  body.innerHTML = '<div class="fx-loading">Carregando o cadastro…</div>';
  try {
    const html = await carregar();
    if (seq === _requestSeq) {
      body.innerHTML = html || '<div class="fx-loading">Cadastro não encontrado.</div>';
      aoMontar?.(body); // listeners do conteúdo (ex.: nomes clicáveis)
    }
  } catch (err) {
    if (seq === _requestSeq) body.innerHTML = `<div class="fx-loading">Falha ao carregar: ${esc(err?.message)}</div>`;
  }
}
