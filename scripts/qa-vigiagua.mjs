#!/usr/bin/env node
/**
 * qa-vigiagua — captação para consumo humano (SISAGUA/VIGIAGUA, público):
 *   1. a camada carrega um ponto por captação de SAA/SAC e o hover mostra a solução;
 *   2. a ficha municipal traz "Água para consumo humano · VIGIAGUA";
 *   3. a ficha regional soma a população de dois municípios.
 *
 * Uso: node scripts/qa-vigiagua.mjs [--url http://localhost:5173] [--shot arquivo.png]
 */
import { readFileSync } from 'node:fs';
import {
  argValue, createReport, hoverTooltip, launchQaBrowser, openApp, setCamera, setLayer, waitForStats, waitMapIdle,
} from './lib/qaBrowser.mjs';

const url = argValue('--url', process.env.QA_BASE_URL || 'http://localhost:5173');
const shot = argValue('--shot', '');
const PUB = new URL('../public/data/', import.meta.url);
const G = JSON.parse(readFileSync(new URL('vigiagua-captacao-pr.geojson', PUB), 'utf8'));
const M = JSON.parse(readFileSync(new URL('vigiagua-municipios.json', PUB), 'utf8'));
// SAA com nome, sem outro ponto a menos de ~100 m.
const longe = (f) => G.features.every((o) => o === f || Math.hypot(
  o.geometry.coordinates[0] - f.geometry.coordinates[0], o.geometry.coordinates[1] - f.geometry.coordinates[1]) > 0.001);
const alvo = G.features.find((f) => f.properties.forma === 'SAA' && f.properties.solucao && longe(f));
const [LON, LAT] = alvo.geometry.coordinates;
const fmt = (v) => Number(v).toLocaleString('pt-BR');
const popTotal = (ibges) => ibges.reduce((a, i) => a + Object.values(M.municipios[i]?.pop ?? {}).reduce((b, p) => b + p.pop, 0), 0);

const { check, finish } = createReport('qa-vigiagua');
const { browser, page, errors } = await launchQaBrowser({
  viewport: { width: 1440, height: 900 },
  ignoreConsole: /Failed to load resource|ERR_|AJAXError|net::|CORS policy|401|DataGeo/i,
});

const secao = () => page.evaluate(() => [...document.querySelectorAll('#datageo-ficha .fx-section')]
  .find((s) => (s.querySelector('h3')?.textContent ?? '').startsWith('Água para consumo humano'))?.textContent ?? '');
const espera = (t) => page.waitForFunction((x) => document.querySelector('#datageo-ficha')?.textContent.includes(x),
  { timeout: 60_000 }, t).catch(() => {});

try {
  await openApp(page, url);
  await page.keyboard.press('Escape');
  await setLayer(page, 'datageo-vigiagua', true);
  const { stats } = await waitForStats(page, 'datageo-vigiagua', 's => s.count > 0 || s.error', 120_000);
  check('camada carrega um ponto por captação SAA/SAC', stats?.count === G.features.length, { stats, esperado: G.features.length });

  await setCamera(page, { lon: LON, lat: LAT, alt: 3_000 });
  await waitMapIdle(page, 60_000);
  const tip = await hoverTooltip(page, LON, LAT, /SISAGUA/);
  check('hover: solução e forma', tip.includes(alvo.properties.solucao) && /Sistema de abastecimento/.test(tip), tip.slice(0, 250));
  if (shot) await page.screenshot({ path: shot.replace(/\.png$/, '-mapa.png') });

  const ibge = alvo.properties.ibge;
  await page.evaluate(async (i) => {
    const { openMunicipioFicha } = await import('/src/maplibre/layers/municipios.js');
    await openMunicipioFicha(i, '');
  }, ibge);
  const txtMun = `População abastecida (cadastro ${M.anoCadastro}): ${fmt(popTotal([ibge]))}`;
  await espera(txtMun);
  const mun = await secao();
  check('ficha municipal: VIGIAGUA', mun.includes(txtMun) && /Vigilância .* fora do padrão/.test(mun), mun.slice(0, 300));
  if (shot) {
    await page.evaluate(() => [...document.querySelectorAll('#datageo-ficha .fx-section h3')]
      .find((h) => h.textContent.startsWith('Água para consumo'))?.scrollIntoView());
    await page.screenshot({ path: shot });
  }

  const ibges = ['4119905', '4106902'];
  await page.evaluate(async (l) => {
    const { openFichaRegiao } = await import('/src/datageoFicha.js');
    await openFichaRegiao({ nome: 'Teste', meta: '', ibges: l });
  }, ibges);
  const txtReg = `População abastecida (cadastro ${M.anoCadastro}): ${fmt(popTotal(ibges))}`;
  await espera(txtReg);
  const reg = await secao();
  check('ficha regional: população somada', reg.includes(txtReg), reg.slice(0, 300));
  check('sem erros de página', errors.length === 0, errors.slice(0, 5));
} catch (err) {
  check('execução sem exceção', false, err?.stack ?? String(err));
} finally {
  await browser.close();
}
finish();
