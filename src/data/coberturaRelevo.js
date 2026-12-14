// src/data/coberturaRelevo.js
//
// Alcance nominal das torres com sombra de relevo, por município
// (estudo cobertura-relevo-pr: viewshed de cada site no MDE de 12,5 m,
// calibrado nas predições das operadoras). Arquivo público
// /data/cobertura-relevo-pr.json; regional e estado ponderam pela área.

const TECS = Object.freeze(['2G', '3G', '4G', '5G']);

let p = null;
/** O JSON do estudo, ou null (falha). Nunca lança; falha não fica em cache. */
export function loadCoberturaRelevo() {
  p ??= fetch('/data/cobertura-relevo-pr.json')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (!d) p = null;
      return d;
    });
  return p;
}

/**
 * % da área por tecnologia, ponderado pela área dos municípios pedidos.
 * @returns {{km2:number, tec:Record<string,{nominal:number, relevo:number}>, pred4G:number|null,
 *            parametros:object, fonte:string, geradoDe:string}|null}
 */
export function somarCoberturaRelevo(dados, ibges) {
  const regs = (ibges ?? []).map((c) => dados?.municipios?.[String(c)]).filter((r) => r && r.km2 > 0);
  if (!regs.length) return null;
  const km2 = regs.reduce((a, r) => a + r.km2, 0);
  const media = (f) => regs.reduce((a, r) => a + (Number(f(r)) || 0) * r.km2, 0) / km2;
  const tec = {};
  for (const t of TECS) {
    if (!regs.some((r) => Array.isArray(r[t]))) continue;
    tec[t] = { nominal: media((r) => r[t]?.[0]), relevo: media((r) => r[t]?.[1]) };
  }
  const comPred = regs.filter((r) => Number.isFinite(r.pred4G));
  return {
    km2,
    tec,
    pred4G: comPred.length === regs.length ? media((r) => r.pred4G) : null,
    parametros: dados.parametros ?? {},
    fonte: dados.fonte ?? '',
    geradoDe: dados.geradoDe ?? '',
  };
}

export async function getCoberturaRelevo(ibges) {
  return somarCoberturaRelevo(await loadCoberturaRelevo(), ibges);
}
