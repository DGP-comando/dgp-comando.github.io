#!/usr/bin/env node
/**
 * qa-queimadas-inpe — focos de calor do INPE (Programa Queimadas, WFS ao vivo):
 *   1. a camada carrega os focos dos últimos 7 dias do PR e o hover mostra o card;
 *   2. a ficha municipal traz "Focos de calor · INPE" com o satélite de referência;
 *   3. a ficha regional lista os municípios com mais focos.
 * Em época de chuva o PR pode ficar sem focos: aí só checa a ficha (zeros).
 *
 * Uso: node scripts/qa-queimadas-inpe.mjs [--url http://localhost:5173] [--shot arquivo.png]
 */
import { fetchFocosEstado } from '../src/data/queimadasInpe.js';
import {
  argValue, createReport, hoverTooltip, launchQaBrowser, openApp, setCamera, setLayer, waitForStats, waitMapIdle,
} from './lib/qaBrowser.mjs';

const url = argValue('--url', process.env.QA_BASE_URL || 'http://localhost:5173');
const shot = argValue('--shot', '');
const { focos } = await fetchFocosEstado();
// Foco sem vizinho a menos de ~1 km, para o hover não pegar outro.
const alvo = focos.find((f) => focos.every((o) => o === f || Math.hypot(o.lon - f.lon, o.lat - f.lat) > 0.01));
const IBGE = alvo?.ibge ?? '4106902';

const { check, finish } = createReport('qa-queimadas-inpe');
const { browser, page, errors } = await launchQaBrowser({
  viewport: { width: 1440, height: 900 },
  ignoreConsole: /Failed to load resource|ERR_|AJAXError|net::|CORS policy|401|DataGeo/i,
});

// Observado num dev com HMR (arquivo editado com o servidor no ar): o import
// direto de /src/datageoFicha.js abriu um segundo #datageo-ficha. Cada ficha é
// lida no painel com o nome dela, o que funciona nos dois casos.
const secao = (nome) => page.evaluate((n) => {
  const painel = [...document.querySelectorAll('#datageo-ficha')].find((p) => p.querySelector('.fx-nome')?.textContent === n);
  return [...(painel?.querySelectorAll('.fx-section') ?? [])]
    .find((s) => (s.querySelector('h3')?.textContent ?? '').startsWith('Focos de calor · INPE'))?.textContent ?? '';
}, nome);
const espera = (nome) => page.waitForFunction(
  (n) => [...document.querySelectorAll('#datageo-ficha')].some((p) => p.querySelector('.fx-nome')?.textContent === n
    && p.querySelector('.fx-body')?.textContent.includes('Focos de calor · INPE')),
  { timeout: 60_000 }, nome,
).catch(() => {});

try {
  await openApp(page, url);
  await page.keyboard.press('Escape');
  await setLayer(page, 'datageo-queimadas-inpe', true);
  const { stats } = await waitForStats(page, 'datageo-queimadas-inpe', 's => s.count >= 0 || s.error', 120_000);
  check('camada carrega sem erro', !stats?.error && Number.isFinite(stats?.count), { stats, noNode: focos.length });

  if (alvo) {
    await setCamera(page, { lon: alvo.lon, lat: alvo.lat, alt: 3_000 });
    await waitMapIdle(page, 60_000);
    const tip = await hoverTooltip(page, alvo.lon, alvo.lat, /Programa Queimadas/);
    check('hover: município e satélite', tip.includes(alvo.municipio) && tip.includes(alvo.satelite), tip.slice(0, 250));
    if (shot) await page.screenshot({ path: shot.replace(/\.png$/, '-mapa.png') });
  }

  const MUN = alvo?.municipio ?? 'Curitiba';
  await page.evaluate(async (i, n) => {
    const { openMunicipioFicha } = await import('/src/maplibre/layers/municipios.js');
    await openMunicipioFicha(i, n);
  }, IBGE, MUN);
  await espera(MUN);
  const mun = await secao(MUN);
  check('ficha municipal: seção INPE do município (sem lista regional)',
    /Satélite de referência/.test(mun) && /Todos os satélites/.test(mun) && !/Mais focos/.test(mun), mun.slice(0, 400));
  if (shot) await page.screenshot({ path: shot });

  const ibges = [...new Set([IBGE, ...focos.map((f) => f.ibge)])].slice(0, 4);
  if (ibges.length < 2) ibges.push('4106902');
  await page.evaluate(async (l) => {
    const { openFichaRegiao } = await import('/src/datageoFicha.js');
    await openFichaRegiao({ nome: 'Teste', meta: '', ibges: l });
  }, ibges);
  await espera('Teste');
  const reg = await secao('Teste');
  check('ficha regional: seção INPE com os municípios', /Satélite de referência/.test(reg) && (!focos.length || /Mais focos/.test(reg)), reg.slice(0, 400));
  check('sem erros de página', errors.length === 0, errors.slice(0, 5));
} catch (err) {
  check('execução sem exceção', false, err?.stack ?? String(err));
} finally {
  await browser.close();
}
finish();
