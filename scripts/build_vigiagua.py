"""VIGIAGUA / SISAGUA (Ministério da Saúde): captação, população abastecida e
qualidade da água para consumo humano no PR.

Fonte: dados abertos do SUS (dadosabertos.saude.gov.br, conjuntos SISAGUA),
arquivos CSV em s3 ckan.saude.gov.br/SISAGUA, baixados para
data/cache/sisagua (fora do git):
  cadastro_pontos_captacao_csv.zip          pontos de captação (com lat/lon)
  cadastro_populacao_abastecida_csv.zip     população por forma de abastecimento
  vigilancia_parametros_basicos_AAAA_csv.zip análises do setor saúde (VIGIAGUA)

Saídas (públicas):
  public/data/vigiagua-captacao-pr.geojson  pontos de captação de SAA e SAC do
      último ano do cadastro. SAI (solução individual = um domicílio) NÃO entra
      no mapa (LGPD): só nas contagens. De SAC só sai o nome da instituição
      quando ela tem CNPJ; o nome da solução/ponto pode ser de pessoa física.
  public/data/vigiagua-municipios.json      por município (IBGE 7 dígitos):
      população abastecida e soluções por forma, pontos de captação por tipo e
      as análises de vigilância dos últimos 12 meses em CONTAGENS (a ficha
      regional soma), por forma de abastecimento.

Padrões (Portaria GM/MS 888/2021, anexo XX): E. coli e coliformes totais
ausentes; turbidez até 5 uT na distribuição; cloro residual livre mínimo de
0,2 mg/L (só SAA/SAC, que têm desinfecção obrigatória).

Roda todo mês no Actions (.github/workflows/atualiza-vigiagua.yml). Rebaixa
um zip quando o tamanho no S3 muda; aborta sem gravar se o resultado vier
abaixo dos mínimos (MIN_*), para uma fonte quebrada não apagar a camada.

    py -3 scripts/build_vigiagua.py
"""
import io
import sys
import json
import urllib.request
import zipfile
from datetime import date, timedelta
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / 'data' / 'cache' / 'sisagua'
PUB = RAIZ / 'public' / 'data'
S3 = 'https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SISAGUA/'
FORMAS = ('SAA', 'SAC', 'SAI')
TURBIDEZ_MAX = 5.0
CLORO_MIN = 0.2
# Mínimos da saída (cadastro 2026: 3.345 pontos, 399 municípios, 66 mil amostras).
MIN_PONTOS = 2000
MIN_MUNICIPIOS = 350
MIN_AMOSTRAS = 30_000


def tamanho_remoto(url):
    """Content-Length no S3; None se não der para consultar (fica o cache)."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), timeout=60) as r:
            return int(r.headers['Content-Length'])
    except Exception as e:
        print(f'  HEAD {url}: {e}')
        return None


def baixa(nome):
    """Zip no cache; rebaixa quando o tamanho publicado mudou."""
    arq = CACHE / f'{nome}_csv.zip'
    url = S3 + arq.name
    remoto = tamanho_remoto(url)
    if arq.exists() and remoto in (None, arq.stat().st_size):
        return arq
    if remoto is None:
        raise FileNotFoundError(url)
    CACHE.mkdir(parents=True, exist_ok=True)
    print('baixando', arq.name, f'({remoto / 1e6:.0f} MB)')
    tmp = arq.with_suffix('.part')
    urllib.request.urlretrieve(url, tmp)
    tmp.replace(arq)
    return arq


def le_pr(nome, colunas):
    """Só as linhas do PR (o CSV nacional passa de 1 GB): lê em blocos do zip."""
    with zipfile.ZipFile(baixa(nome)) as z, z.open(z.namelist()[0]) as f:
        txt = io.TextIOWrapper(f, encoding='latin-1')
        blocos = pd.read_csv(txt, sep=';', dtype=str, usecols=['SG_UF', *colunas], chunksize=500_000)
        return pd.concat([b[b.SG_UF == 'PR'] for b in blocos], ignore_index=True)


def num(s):
    return pd.to_numeric(s.str.replace(',', '.', regex=False), errors='coerce')


def ultimo_ano(df):
    """Ano mais recente com pelo menos metade das linhas do anterior: no começo
    do ano o cadastro novo ainda está sendo preenchido."""
    n = df.NU_ANO.value_counts().sort_index()
    if len(n) > 1 and n.iloc[-1] < n.iloc[-2] / 2:
        print(f'  {n.index[-1]} incompleto ({n.iloc[-1]} linhas): fica {n.index[-2]}')
        return n.index[-2]
    return n.index[-1]


def municipios():
    mun = gpd.read_file(PUB / 'municipios-pr.geojson').to_crs('EPSG:4674')
    ibge7 = {str(c)[:6]: str(c) for c in mun.CD_MUN}
    pr = shapely.union_all(mun.geometry.buffer(0.01).values)
    shapely.prepare(pr)
    return ibge7, pr


def captacao(ibge7, pr):
    p = le_pr('cadastro_pontos_captacao', [
        'CO_MUNICIPIO_IBGE', 'NU_CNPJ_INSTITUICAO', 'NO_INSTITUICAO', 'TP_ABASTECIMENTO',
        'NU_SOLUCAO_ABASTECIMENTO', 'NO_SOLUCAO_ABASTECIMENTO', 'NU_ANO', 'TP_CAPTACAO',
        'NO_CATEGORIA_MANANCIAL', 'NO_MANANCIAL', 'TP_CATEGORIA_CAPT_SUB', 'NO_PONTO_CAPTACAO',
        'ST_OUTORGA', 'NU_LATITUDE', 'NU_LONGITUDE', 'NU_VAZAO_CAPTADA'])
    ano = ultimo_ano(p)
    p = p[p.NU_ANO == ano].drop_duplicates(
        ['NU_SOLUCAO_ABASTECIMENTO', 'NO_PONTO_CAPTACAO', 'NU_LATITUDE', 'NU_LONGITUDE'])
    p = p.assign(ibge=p.CO_MUNICIPIO_IBGE.map(ibge7))
    print(f'captação {ano}: {len(p)} pontos ({p.TP_ABASTECIMENTO.value_counts().to_dict()})')

    # Contagem por município: todas as formas, inclusive SAI.
    cont = {}
    for (ib, forma, tipo), n in p.groupby(['ibge', 'TP_ABASTECIMENTO', 'TP_CAPTACAO']).size().items():
        cont.setdefault(ib, {}).setdefault(forma, {})['sup' if tipo == 'SUPERFICIAL' else 'sub'] = int(n)

    col = p[p.TP_ABASTECIMENTO.isin(['SAA', 'SAC'])].copy()
    col['lat'], col['lon'] = num(col.NU_LATITUDE), num(col.NU_LONGITUDE)
    col = col.dropna(subset=['lat', 'lon'])
    dentro = shapely.contains_xy(pr, col.lon.values, col.lat.values)
    print(f'  SAA/SAC com coordenada: {len(col)}; fora do PR (descartados): {(~dentro).sum()}')
    col = col[dentro]

    def txt(v):
        return None if pd.isna(v) or not str(v).strip() else str(v).strip()

    feats = []
    for r in col.itertuples():
        saa = r.TP_ABASTECIMENTO == 'SAA'
        pj = txt(r.NU_CNPJ_INSTITUICAO) is not None
        sup = r.TP_CAPTACAO == 'SUPERFICIAL'
        vazao = num(pd.Series([r.NU_VAZAO_CAPTADA])).iloc[0]
        props = {
            'forma': r.TP_ABASTECIMENTO,
            'tipo': 'sup' if sup else 'sub',
            'ibge': r.ibge,
            'solucao': txt(r.NO_SOLUCAO_ABASTECIMENTO) if saa else None,
            'ponto': txt(r.NO_PONTO_CAPTACAO) if saa else None,
            'instituicao': txt(r.NO_INSTITUICAO) if (saa or pj) else None,
            'manancial': (txt(r.NO_MANANCIAL) or txt(r.NO_CATEGORIA_MANANCIAL)) if sup else txt(r.TP_CATEGORIA_CAPT_SUB),
            'outorga': {'S': 1, 'N': 0}.get(r.ST_OUTORGA),
            'vazao': round(float(vazao), 2) if pd.notna(vazao) and vazao > 0 else None,
        }
        feats.append({'type': 'Feature',
                      'geometry': {'type': 'Point', 'coordinates': [round(r.lon, 5), round(r.lat, 5)]},
                      'properties': {k: v for k, v in props.items() if v is not None}})
    return ano, cont, feats


def populacao(ibge7):
    a = le_pr('cadastro_populacao_abastecida', [
        'CO_MUNICIPIO_IBGE', 'TP_ABASTECIMENTO', 'NU_SOLUCAO_ABASTECIMENTO', 'NU_ANO',
        'DT_INCLUSAO_REGISTRO', 'NU_VALOR_POPULACAO_ESTIMADA', 'NU_VALOR_RURAL'])
    ano = ultimo_ano(a)
    a = (a[a.NU_ANO == ano].sort_values('DT_INCLUSAO_REGISTRO')
         .drop_duplicates('NU_SOLUCAO_ABASTECIMENTO', keep='last'))
    a = a.assign(ibge=a.CO_MUNICIPIO_IBGE.map(ibge7),
                 pop=num(a.NU_VALOR_POPULACAO_ESTIMADA).fillna(0), rural=num(a.NU_VALOR_RURAL).fillna(0))
    print(f'população {ano}: {len(a)} soluções, {a["pop"].sum():,.0f} pessoas')
    out = {}
    for (ib, forma), g in a.groupby(['ibge', 'TP_ABASTECIMENTO']):
        out.setdefault(ib, {})[forma] = {'n': len(g), 'pop': int(g['pop'].sum()), 'rural': int(g.rural.sum())}
    return ano, out


def vigilancia(ibge7):
    cols = ['CO_MUNICIPIO_IBGE', 'NU_AMOSTRA', 'TP_ABASTECIMENTO', 'DT_COLETA', 'TP_ZONA', 'PARAMETRO', 'RESULTADO']
    anos = []
    hoje = date.today().year
    for ano in (hoje, hoje - 1):  # a janela de 12 meses cruza o ano
        try:
            anos.append(le_pr(f'vigilancia_parametros_basicos_{ano}', cols))
        except Exception as e:  # ano ainda não publicado
            print(f'  vigilância {ano}: {e}')
    if not anos:
        sys.exit('vigilância: nenhum arquivo anual encontrado')
    v = pd.concat(anos, ignore_index=True)
    v['dt'] = pd.to_datetime(v.DT_COLETA.str[:10], format='%Y/%m/%d', errors='coerce')
    fim = v.dt.max()
    ini = fim - timedelta(days=365)
    v = v[(v.dt > ini) & v.TP_ABASTECIMENTO.isin(FORMAS)].assign(ibge=v.CO_MUNICIPIO_IBGE.map(ibge7))
    n_amostras = v.NU_AMOSTRA.nunique()
    print(f'vigilância {ini:%d/%m/%Y}–{fim:%d/%m/%Y}: {n_amostras} amostras, {len(v)} análises')
    if n_amostras < MIN_AMOSTRAS:
        sys.exit(f'vigilância: {n_amostras} amostras < {MIN_AMOSTRAS}; nada gravado')

    res = v.RESULTADO.str.upper().str.strip()
    val = num(v.RESULTADO).where(~res.isin(['MENOR_LD', 'MENOR_LQ']), 0.0)
    par = v.PARAMETRO.fillna('')
    testes = {
        'ec': (par == 'Escherichia coli', res == 'PRESENTE'),
        'ct': (par == 'Coliformes totais', res == 'PRESENTE'),
        'tu': (par.str.startswith('Turbidez') & val.notna(), val > TURBIDEZ_MAX),
        'cl': (par.str.startswith('Cloro residual livre') & val.notna() & v.TP_ABASTECIMENTO.isin(['SAA', 'SAC']),
               val < CLORO_MIN),
    }
    out = {}
    for (ib, forma), g in v.groupby(['ibge', 'TP_ABASTECIMENTO']):
        d = {'amostras': int(g.NU_AMOSTRA.nunique())}
        for k, (sel, fora) in testes.items():
            s = sel.loc[g.index]
            if s.any():
                d[k] = [int(s.sum()), int((s & fora.loc[g.index]).sum())]
        out.setdefault(ib, {})[forma] = d
    return {'inicio': ini.strftime('%Y-%m-%d'), 'fim': fim.strftime('%Y-%m-%d')}, out


def main():
    ibge7, pr = municipios()
    ano_cap, cont, feats = captacao(ibge7, pr)
    ano_pop, pop = populacao(ibge7)
    periodo, vig = vigilancia(ibge7)
    muns = {}
    for ib in sorted(set(ibge7.values())):
        it = {k: d[ib] for k, d in (('pop', pop), ('captacao', cont), ('vig', vig)) if ib in d}
        if it:
            muns[ib] = it
    if len(feats) < MIN_PONTOS or len(muns) < MIN_MUNICIPIOS:
        sys.exit(f'{len(feats)} pontos / {len(muns)} municípios abaixo do mínimo; nada gravado')

    PUB.joinpath('vigiagua-captacao-pr.geojson').write_text(json.dumps(
        {'type': 'FeatureCollection', 'ano': int(ano_cap), 'features': feats},
        ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    PUB.joinpath('vigiagua-municipios.json').write_text(json.dumps({
        'fonte': 'Ministério da Saúde · SISAGUA/VIGIAGUA (dados abertos do SUS)',
        'anoCadastro': int(ano_pop), 'anoCaptacao': int(ano_cap), 'vigilancia': periodo,
        'municipios': muns,
    }, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(feats)} pontos no mapa; {len(muns)} municípios no resumo')


if __name__ == '__main__':
    main()
