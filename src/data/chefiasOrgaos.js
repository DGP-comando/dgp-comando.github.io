// src/data/chefiasOrgaos.js
//
// Chefias regionais para o topo da ficha municipal:
//   - SEAB (núcleo regional) e ADAPAR (escritório regional e local):
//     /data/chefias-orgaos-pr.json, público, gerado por
//     scripts/build_chefias_orgaos.py a partir dos sites dos dois órgãos.
//   - Contato do escritório regional do IDR: /privado/unidades-idr-pr.geojson
//     (o mesmo da camada Unidades do IDR; externo não recebe).
// Os dois loaders nunca lançam: a ficha segue sem a linha.

import { dgFetchData } from './datageoClient.js';
import { normNome } from './servidoresIdr.js';

const CHEFIAS_URL = '/data/chefias-orgaos-pr.json';
const UNIDADES_URL = '/privado/unidades-idr-pr.geojson';

function carregador(url, buscar) {
  let promessa = null;
  return () => {
    promessa ??= buscar(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: HTTP ${r.status}`))))
      .catch((err) => {
        console.warn('[DataGeo:chefias]', err?.message);
        promessa = null; // falha não fica em cache
        return null;
      });
    return promessa;
  };
}

export const getChefiasOrgaos = carregador(CHEFIAS_URL, (u) => fetch(u));
export const getUnidadesIdr = carregador(UNIDADES_URL, dgFetchData);

/** Propriedades do escritório regional do IDR (tipo 'regional') da regional dada, ou null. */
export function escritorioRegionalIdr(unidades, regional) {
  const alvo = normNome(regional);
  if (!alvo || !unidades?.features) return null;
  const f = unidades.features.find((x) => x.properties?.tipo === 'regional' && normNome(x.properties.regional) === alvo);
  return f ? f.properties : null;
}
