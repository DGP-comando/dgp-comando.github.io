// scripts/build_resumos_externos.mjs
//
// Gera em data/privado/externo/ a cópia dos resumos das bases restritas que o
// usuário externo pode ver na ficha municipal (sem registro individual, com
// supressão de célula pequena, sem bloco que soma a total). Ela sobe para o
// bucket em externo/, a única pasta que a migration 060 do c2-parana libera
// ao externo. Regras em src/data/resumosExternos.js.
//
// Rodar quando for liberar uma nova versão da cópia (congelada entre versões;
// upload_privado.py --externo chama este script e sobe externo/):
//
//     node scripts/build_resumos_externos.mjs
//
// Arquivo de origem ausente: apaga a cópia externa dele e falha (cópia velha,
// feita com regras antigas, não pode subir para o bucket).

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adaparExterno, cafMunicipiosExterno, cafPjExterno, contarSuprimidas, indicadoresExterno,
  susafExterno, ursGetecExterno,
} from '../src/data/resumosExternos.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIV = path.join(RAIZ, 'data', 'privado');
const OUT = path.join(PRIV, 'externo');

// origem em data/privado -> [destino em data/privado/externo, transformação]
export const RESUMOS = [
  ['caf-municipios.json', 'caf-municipios.json', cafMunicipiosExterno],
  ['caf-pj.json', 'caf-pj-municipios.json', cafPjExterno],
  ['adapar-exploracoes-municipios.json', 'adapar-exploracoes-municipios.json', adaparExterno],
  ['susaf-pr.json', 'susaf-pr.json', susafExterno],
  ['indicadores-municipios.json', 'indicadores-municipios.json', indicadoresExterno],
  ['getec-urs-pr.geojson', 'getec-urs-municipios.json', ursGetecExterno],
];

/** Famílias ativas (última extração) por município: base das subcontagens de outros arquivos. */
function ativasPorMunicipio() {
  const arq = path.join(PRIV, 'caf-municipios.json');
  if (!existsSync(arq)) return {};
  const d = JSON.parse(readFileSync(arq, 'utf8'));
  const ultima = (s) => Object.entries(s ?? {}).sort(([a], [b]) => a.localeCompare(b)).at(-1)?.[1];
  return Object.fromEntries(Object.entries(d.municipios ?? {}).map(([k, m]) => [k, ultima(m.caf)]));
}

function main() {
  mkdirSync(OUT, { recursive: true });
  const ativas = ativasPorMunicipio();
  let faltou = 0;
  for (const [origem, destino, fn] of RESUMOS) {
    const arq = path.join(PRIV, origem);
    if (!existsSync(arq)) {
      rmSync(path.join(OUT, destino), { force: true });
      console.error(`ERRO: ${origem} não está em data/privado/; ${destino} apagado de externo/.`);
      faltou += 1;
      continue;
    }
    const bruto = JSON.parse(readFileSync(arq, 'utf8'));
    const ext = { ...fn(bruto, ativas), geradoEm: new Date().toISOString() };
    const texto = JSON.stringify(ext);
    writeFileSync(path.join(OUT, destino), texto, 'utf8');
    const suprimidas = origem.endsWith('.geojson') ? '-' : contarSuprimidas(bruto, ext);
    console.log(`${destino.padEnd(38)} ${(texto.length / 1024).toFixed(0).padStart(5)} KB · células suprimidas: ${suprimidas}`);
  }
  if (faltou) process.exit(1);
}

main();
