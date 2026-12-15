// src/avisoMudanca.js
//
// Aviso de mudança de endereço, antes do login (main.js). Aparece a cada
// entrada, inclusive com sessão salva, e só no endereço antigo: o mesmo código
// roda no servidor novo, onde o aviso não faz sentido.

export const HOST_ANTIGO = 'dgp-comando.github.io';
export const ENDERECO_NOVO = 'https://planejamento.177-220-151-134.sslip.io/dgp/';

/** Link para o endereço novo, mantendo o que um link compartilhado carrega. */
export function destino({ search = '', hash = '' } = {}) {
  return `${ENDERECO_NOVO}${search}${hash}`;
}

export const deveAvisar = (hostname) => hostname === HOST_ANTIGO;

const el = (tag, props) => Object.assign(document.createElement(tag), props);

/** Resolve na hora fora do endereço antigo; nele, só se a pessoa optar por ficar. */
export function avisarMudanca(loc = location) {
  if (!deveAvisar(loc.hostname)) return Promise.resolve();
  const content = document.querySelector('#loading-screen .loader-content');
  const status = content.querySelector('.loader-status');
  status.hidden = true;

  const box = el('section', { className: 'login-form aviso-mudanca' });
  box.setAttribute('aria-labelledby', 'aviso-mudanca-titulo');
  const ir = el('a', { className: 'aviso-mudanca-ir', href: destino(loc), textContent: 'Ir para o novo endereço' });
  const ficar = el('button', { type: 'button', className: 'login-secundario', textContent: 'Continuar aqui desta vez' });
  box.append(
    el('h2', { id: 'aviso-mudanca-titulo', className: 'aviso-mudanca-titulo', textContent: 'O DataGeo mudou de endereço' }),
    el('p', { className: 'login-hint', textContent: 'Entre direto pelo novo endereço e troque o link salvo nos seus favoritos:' }),
    el('p', { className: 'aviso-mudanca-url', textContent: ENDERECO_NOVO }),
    ir,
    ficar,
  );
  content.append(box);
  ir.focus();

  return new Promise((resolve) => {
    ficar.addEventListener('click', () => {
      box.remove();
      status.hidden = false;
      resolve();
    });
  });
}
