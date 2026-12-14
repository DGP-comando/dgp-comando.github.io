// src/fichaLargura.js
//
// Largura da ficha: arrastar a borda esquerda, usar os atalhos (compacta,
// ampla, painel) ou as setas na alça. A largura fica no localStorage. Com a
// ficha larga, o corpo vira grade (CSS @container em datageoFicha.js): as
// seções de cada grupo lado a lado, como um painel de BI.
//
// Sem DOM aqui além de ligarLargura(); o resto é aritmética testável.

export const LARGURA_KEY = 'dgp:ficha:largura';
export const MIN = 320;
export const PADRAO = 360;
const MARGEM = 32; // espaço que sobra à esquerda da ficha
const PASSO = 40;

/** Largura máxima para a janela (deixa um respiro à esquerda). */
export const maxima = (janela) => Math.max(MIN, Math.round(janela - MARGEM));

/** Prende a largura entre o mínimo e o que cabe na janela. */
export function prender(largura, janela) {
  const n = Number(largura);
  if (!Number.isFinite(n)) return Math.min(PADRAO, maxima(janela));
  return Math.min(Math.max(Math.round(n), MIN), maxima(janela));
}

/** Atalhos: compacta (a de sempre), ampla (duas colunas) e painel (quase a tela toda). */
export function atalhos(janela) {
  return [
    { id: 'compacta', rotulo: 'Compacta', largura: prender(PADRAO, janela) },
    { id: 'ampla', rotulo: 'Ampla', largura: prender(720, janela) },
    { id: 'painel', rotulo: 'Painel', largura: prender(Math.min(janela * 0.82, 1600), janela) },
  ];
}

/** Atalho mais próximo da largura atual (para marcar o botão ativo). */
export function atalhoAtivo(largura, janela) {
  return atalhos(janela).reduce((m, a) => (Math.abs(a.largura - largura) < Math.abs(m.largura - largura) ? a : m)).id;
}

/** Nova largura ao arrastar a borda esquerda: puxar para a esquerda alarga. */
export const arrastar = (inicial, xInicio, xAgora, janela) => prender(inicial + (xInicio - xAgora), janela);

/** Setas na alça: ← alarga, → estreita; Home/End vão aos extremos. null = tecla ignorada. */
export function teclar(largura, tecla, janela) {
  if (tecla === 'ArrowLeft') return prender(largura + PASSO, janela);
  if (tecla === 'ArrowRight') return prender(largura - PASSO, janela);
  if (tecla === 'Home') return maxima(janela);
  if (tecla === 'End') return MIN;
  return null;
}

function lerLargura() {
  try {
    return Number(localStorage.getItem(LARGURA_KEY)) || PADRAO;
  } catch {
    return PADRAO;
  }
}

function gravarLargura(l) {
  try {
    localStorage.setItem(LARGURA_KEY, String(l));
  } catch { /* sem storage: vale só nesta aba */ }
}

/**
 * Liga a alça e os atalhos ao painel. `painel` é o <aside id="datageo-ficha">
 * com `.fx-resize` e `.fx-larguras` já no HTML.
 */
export function ligarLargura(painel) {
  const alca = painel.querySelector('.fx-resize');
  const botoes = painel.querySelector('.fx-larguras');
  let atual = prender(lerLargura(), window.innerWidth);

  const aplicar = (l, gravar = true) => {
    atual = prender(l, window.innerWidth);
    painel.style.setProperty('--fx-largura', `${atual}px`);
    alca?.setAttribute('aria-valuenow', String(atual));
    alca?.setAttribute('aria-valuemax', String(maxima(window.innerWidth)));
    const ativo = atalhoAtivo(atual, window.innerWidth);
    botoes?.querySelectorAll('button[data-largura]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.largura === ativo)));
    if (gravar) gravarLargura(atual);
  };

  botoes?.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-largura]');
    if (!b) return;
    const a = atalhos(window.innerWidth).find((x) => x.id === b.dataset.largura);
    if (a) aplicar(a.largura);
  });

  alca?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    alca.setPointerCapture?.(e.pointerId);
    const x0 = e.clientX;
    const l0 = atual;
    painel.classList.add('is-resizing');
    const mover = (ev) => aplicar(arrastar(l0, x0, ev.clientX, window.innerWidth), false);
    const soltar = () => {
      painel.classList.remove('is-resizing');
      alca.removeEventListener('pointermove', mover);
      alca.removeEventListener('pointerup', soltar);
      alca.removeEventListener('pointercancel', soltar);
      gravarLargura(atual);
    };
    alca.addEventListener('pointermove', mover);
    alca.addEventListener('pointerup', soltar);
    alca.addEventListener('pointercancel', soltar);
  });
  alca?.addEventListener('dblclick', () => aplicar(PADRAO));
  alca?.addEventListener('keydown', (e) => {
    const l = teclar(atual, e.key, window.innerWidth);
    if (l === null) return;
    e.preventDefault();
    aplicar(l);
  });

  window.addEventListener('resize', () => aplicar(atual, false));
  aplicar(atual, false);
}

// --- distribuição das seções na grade (ficha larga) ------------------------

/**
 * Quais seções viram linha inteira: as bem mais altas que as vizinhas do
 * mesmo grupo (mais de 2x a mediana e acima de `minPx`), só com 2+ colunas.
 * @param {number[]} alturas altura natural de cada seção, numa coluna
 * @returns {boolean[]}
 */
export function secoesLargas(alturas, colunas, minPx = 420) {
  if (colunas < 2 || alturas.length < 2) return alturas.map(() => false);
  const ord = [...alturas].sort((a, b) => a - b);
  const mediana = ord[Math.floor((ord.length - 1) / 2)];
  return alturas.map((h) => h > minPx && h > 2 * mediana);
}

/**
 * Marca .fx-larga nas seções muito altas de cada grupo aberto: ocupam a
 * linha inteira e o conteúdo corre em colunas (CSS). Mede sem a classe.
 */
export function distribuirSecoes(body) {
  if (!body) return;
  body.querySelectorAll('.fx-grupo').forEach((g) => {
    const secs = [...g.querySelectorAll(':scope > .fx-section')];
    secs.forEach((s) => s.classList.remove('fx-larga'));
    if (g.hidden || getComputedStyle(g).display !== 'grid') return;
    const colunas = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
    secoesLargas(secs.map((s) => s.offsetHeight), colunas)
      .forEach((larga, i) => secs[i].classList.toggle('fx-larga', larga));
  });
}

/** Redistribui quando a largura da ficha ou o conteúdo muda. */
export function ligarDistribuicao(body) {
  if (!body || typeof ResizeObserver === 'undefined') return () => {};
  let largura = -1;
  let pend = 0;
  const agendar = () => {
    cancelAnimationFrame(pend);
    pend = requestAnimationFrame(() => distribuirSecoes(body));
  };
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w !== largura) { largura = w; agendar(); }
  }).observe(body);
  new MutationObserver(agendar).observe(body, { childList: true });
  return agendar;
}
