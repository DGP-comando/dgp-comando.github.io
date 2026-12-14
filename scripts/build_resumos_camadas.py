"""Gera public/data/resumos-camadas-pr.json: resumo por municipio das camadas
publicas que ainda nao tinham secao na ficha (armazens, pivos, GD solar,
comunidades tradicionais e reforma agraria, conectividade, geracao de
energia, SUAS, umidade do solo e previsao de chuva).

So arquivos de public/data, sem dado pessoal: armazem de pessoa fisica entra
so na contagem e na capacidade; GD solar so em numero de sistemas e kW.
Tudo soma por municipio; as medias (umidade, chuva) guardam soma e numero de
celulas para a regional e o estado recalcularem a media ponderada.

Uso: python scripts/build_resumos_camadas.py
Rodar de novo quando alguma das camadas de origem for atualizada.
"""
import gzip
import json
import math
import unicodedata
from collections import defaultdict
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.strtree import STRtree

D = Path(__file__).resolve().parent.parent / 'public' / 'data'
OUT = D / 'resumos-camadas-pr.json'


def ler(nome):
    op = gzip.open if nome.endswith('.gz') else open
    with op(D / nome, 'rt', encoding='utf-8') as f:
        return json.load(f)


def norm(t):
    t = unicodedata.normalize('NFD', str(t or '').lower().strip())
    return ''.join(c for c in t if unicodedata.category(c) != 'Mn')


def km2(geom):
    """Area aproximada em km2 (graus -> km pela latitude do centroide)."""
    lat = geom.centroid.y
    return geom.area * 111.32 * 111.32 * math.cos(math.radians(lat))


# --- malha municipal ---------------------------------------------------------
MUN = ler('municipios-pr.geojson')['features']
IBGES = [f['properties']['CD_MUN'] for f in MUN]
GEOMS = [shape(f['geometry']).buffer(0) for f in MUN]
TREE = STRtree(GEOMS)
POR_NOME = {norm(f['properties']['NM_MUN']): f['properties']['CD_MUN'] for f in MUN}
AREA = {i: km2(g) for i, g in zip(IBGES, GEOMS)}


def mun_do_ponto(x, y):
    p = Point(x, y)
    for k in TREE.query(p):
        if GEOMS[k].covers(p):
            return IBGES[k]
    return None


def mun_da_geom(geom):
    return mun_do_ponto(*geom.representative_point().coords[0])


def intersecoes(geom):
    """[(ibge, fracao da geometria dentro do municipio)]."""
    tot = geom.area or 1
    out = []
    for k in TREE.query(geom):
        a = GEOMS[k].intersection(geom).area
        if a > 0:
            out.append((IBGES[k], a / tot))
    return out


R = defaultdict(dict)


def soma(ibge, chave, campo, v: float = 1):
    if not ibge:
        return
    d = R[ibge].setdefault(chave, {})
    d[campo] = d.get(campo, 0) + v


def feats(nome):
    return ler(nome)['features']


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


# --- armazens (CONAB/SICARM) -------------------------------------------------
for f in feats('armazens-conab-pr.geojson'):
    p = f['properties']
    i = mun_do_ponto(*f['geometry']['coordinates'][:2]) or POR_NOME.get(norm(p.get('municipio')))
    soma(i, 'arm', 'n')
    soma(i, 'arm', 't', num(p.get('cap_t')))
    if norm(p.get('entidade')) in ('publica', 'oficial'):
        soma(i, 'arm', 'pub')
    if norm(p.get('entidade')) == 'cooperativa':
        soma(i, 'arm', 'coop')

# --- pivos centrais (ANA) ----------------------------------------------------
for f in feats('pivos-pr.geojson'):
    if f['geometry']['type'] not in ('Polygon', 'MultiPolygon'):
        continue
    p = f['properties']
    i = mun_da_geom(shape(f['geometry'])) or POR_NOME.get(norm(p.get('municipio')))
    soma(i, 'piv', 'n')
    soma(i, 'piv', 'ha', num(p.get('ha')))
    if num(p.get('nOutorgas')) > 0:
        soma(i, 'piv', 'out')

# --- GD solar (ANEEL) --------------------------------------------------------
gd = ler('gd-solar-pr.json.gz')
ci = {c: n for n, c in enumerate(gd['campos'])}
rural = gd['classes'].index('Rural')
for r in gd['p']:
    i = POR_NOME.get(norm(gd['dic']['mun'][r[ci['mun']]]))
    kw = num(r[ci['kw']])
    soma(i, 'gd', 'n')
    soma(i, 'gd', 'kw', kw)
    if r[ci['c']] == rural:
        soma(i, 'gd', 'nR')
        soma(i, 'gd', 'kwR', kw)

# --- reforma agraria e povos tradicionais -------------------------------------
for f in feats('assentamentos-incra-pr.geojson'):
    p = f['properties']
    i = mun_da_geom(shape(f['geometry']).buffer(0)) or POR_NOME.get(norm(p.get('municipio')))
    soma(i, 'ass', 'n')
    soma(i, 'ass', 'fam', num(p.get('familias')))
    soma(i, 'ass', 'ha', num(p.get('area_ha')))
for f in feats('quilombolas-pr.geojson'):
    soma(mun_da_geom(shape(f['geometry']).buffer(0)), 'qui', 'n')
for f in feats('faxinais-pr.geojson'):
    p = f['properties']
    soma(p.get('ibge') or mun_do_ponto(*f['geometry']['coordinates'][:2]), 'fax', 'n')
for f in feats('terras-indigenas-pr.geojson'):
    g = shape(f['geometry']).buffer(0)
    ha = num(f['properties'].get('area_ha')) or km2(g) * 100
    for i, fr in intersecoes(g):
        if fr >= 0.01:
            soma(i, 'ti', 'n')
            soma(i, 'ti', 'ha', ha * fr)

# --- conectividade -----------------------------------------------------------
tor = ler('conectividade-torres.json')
tc = {c: n for n, c in enumerate(tor['campos'])}
for t in tor['torres']:
    i = str(t[tc['ibge']])
    tecs = int(t[tc['tecs']] or 0)
    soma(i, 'tor', 'n')
    if tecs & 4:
        soma(i, 'tor', 'g4')
    if tecs & 8:
        soma(i, 'tor', 'g5')
# conectividade-sem-cobertura.geojson fica de fora: os 1.125 poligonos sao
# todos de Tapejara (levantamento piloto), nao comparam municipios.

# --- energia: geracao e subestacoes ------------------------------------------
for f in feats('usinas-pr.geojson'):
    p = f['properties']
    i = mun_do_ponto(*f['geometry']['coordinates'][:2])
    soma(i, 'usi', 'n')
    soma(i, 'usi', 'kw_' + str(p.get('tipo') or 'outra'), num(p.get('pot_kw')))
for f in feats('subestacoes-pr.geojson'):
    if str(f['properties'].get('planejada')) != 'True':
        soma(mun_do_ponto(*f['geometry']['coordinates'][:2]), 'sub', 'n')

# --- protecao social: equipamentos do SUAS ----------------------------------
ib6 = {i[:6]: i for i in IBGES}
for f in feats('equipamentos-suas-pr.geojson'):
    p = f['properties']
    i = ib6.get(str(p.get('ibge6'))) or mun_do_ponto(*f['geometry']['coordinates'][:2])
    soma(i, 'suas', str(p.get('grupo') or 'outro'))


# --- grades: umidade do solo e previsao de chuva -----------------------------
def grade(bounds, width, height, passo_lon, passo_lat, celulas, valor):
    """Para cada celula com valor, soma no municipio do centro."""
    for k in celulas:
        v = valor(k)
        if v is None:
            continue
        x = bounds['west'] + (k % width) * passo_lon
        y = bounds['south'] + (k // width) * passo_lat
        yield mun_do_ponto(x, y), v


u = ler('umidade-solo-pr.json')
b = u['bounds']
pl = (b['east'] - b['west']) / (u['width'] - 1)
pa = (b['north'] - b['south']) / (u['height'] - 1)
for i, v in grade(b, u['width'], u['height'], pl, pa, range(len(u['pctl'])), lambda k: u['pctl'][k]):
    soma(i, 'umi', 's', v)
    soma(i, 'umi', 'c')
    if v < 30:
        soma(i, 'umi', 'seco')

hist = ler('el-nino-historico-pr.json')
prev = ler('el-nino-previsao-pr.json')
anom = prev['campos']['anom']  # [mes][posicao em hist.celulas], % da normal
n3 = min(3, len(anom))
for n, k in enumerate(hist['celulas']):
    vals = [anom[m][n] for m in range(n3) if anom[m][n] is not None]
    if not vals:
        continue
    x = hist['bounds']['west'] + (k % hist['width']) * hist['passoGraus']
    y = hist['bounds']['south'] + (k // hist['width']) * hist['passoGraus']
    i = mun_do_ponto(x, y)
    soma(i, 'chuva', 's', sum(vals) / len(vals))
    soma(i, 'chuva', 'c')


def arred(d):
    return {k: (round(v, 1) if isinstance(v, float) else v) for k, v in d.items()}


saida = {
    'gerado': __import__('datetime').date.today().isoformat(),
    'fontes': {
        # Mesmas atribuicoes das camadas do mapa (src/maplibre/layers e territoriosSpec).
        'arm': 'CONAB · Cadastro Nacional de Unidades Armazenadoras',
        'piv': 'ANA/INPE (2022) × outorgas IAT/ANA',
        'gd': gd['fonte'],
        'ass': 'INCRA/SIPRA', 'qui': 'IBGE Censo 2022',
        'fax': 'IAT/GeoPR · ZEE-PR', 'ti': 'FUNAI/CMR',
        'tor': tor['fonte'],
        'usi': 'SIGEL/ANEEL', 'sub': 'EPE',
        'suas': 'MDS · Mapa Social',
        'umi': u['fonte'],
        'chuva': f"{prev['fonte']} · média dos meses {', '.join(prev['meses'][:n3])}",
    },
    'umidadeData': u['data'],
    'chuvaMeses': prev['meses'][:n3],
    'areaKm2': {i: round(a, 1) for i, a in AREA.items()},
    'municipios': {i: {k: arred(v) for k, v in sorted(R[i].items())} for i in sorted(R) if i in AREA},
}
OUT.write_text(json.dumps(saida, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
tot = defaultdict(float)
for m in saida['municipios'].values():
    for k, v in m.items():
        for c, n in v.items():
            tot[f'{k}.{c}'] += n
print(f'{len(saida["municipios"])} municipios -> {OUT} ({OUT.stat().st_size // 1024} KB)')
for k in sorted(tot):
    print(f'  {k}: {tot[k]:,.1f}')
