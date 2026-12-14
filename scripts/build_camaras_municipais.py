"""Gera public/data/camaras-municipais-pr.json: vereadores eleitos em 2024
nos 399 municipios do Parana, com partido e votos.

Fonte: JSONs oficiais de resultados do TSE (resultados.tse.jus.br, eleicao
619, cargo 13 = vereador), os mesmos do prefeito em build_municipios_info.py.
Mapeamento cod TSE <-> IBGE do repo betafcc/Municipios-Brasileiros-TSE.

Dado publico de agente politico: so nome de urna, partido, votos e situacao
(o JSON do TSE traz data de nascimento e nome civil, que ficam de fora).
E o resultado da eleicao, nao a composicao atual da camara (licencas,
cassacoes e suplentes que assumiram nao aparecem).

Uso: python scripts/build_camaras_municipais.py
Rodar de novo quando o TSE retotalizar (recontagem, cassacao de chapa).
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_municipios_info import fetch, load_tse_ibge_map, norm, title_pt  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / 'public' / 'data' / 'camaras-municipais-pr.json'
TSE_VEREADOR = 'https://resultados.tse.jus.br/oficial/ele2024/619/dados/pr/pr{cod}-c0013-e000619-u.json'


def eleitos_do_resultado(data):
    """(vagas, [vereador]) do JSON do TSE; eleitos por QP ou por media."""
    vagas, out = None, []
    for carg in data.get('carg', []):
        vagas = int(carg.get('nv') or 0) or None
        for agr in carg.get('agr', []):
            for par in agr.get('par', []):
                for cand in par.get('cand', []):
                    st = norm(cand.get('st', ''))
                    if not st.startswith('eleito'):
                        continue
                    out.append({
                        'nome': title_pt(cand.get('nmu')),
                        'partido': par.get('sg', ''),
                        'votos': int(cand.get('vap') or 0),
                        'situacao': 'média' if 'media' in st else 'QP',
                    })
    out.sort(key=lambda v: (-v['votos'], v['nome']))
    return vagas, out


def fetch_camara(cod_tse):
    try:
        return eleitos_do_resultado(json.loads(fetch(TSE_VEREADOR.format(cod=cod_tse), timeout=30)))
    except Exception as e:
        print(f'  TSE {cod_tse}: {e}')
        return None


def merge_previous(camaras):
    """Falha de rede nao apaga camara: reaproveita a do JSON ja publicado."""
    if not OUT.exists():
        return camaras
    anterior = json.loads(OUT.read_text(encoding='utf-8')).get('municipios', {})
    salvos = 0
    for ibge, entry in anterior.items():
        if ibge not in camaras and entry.get('vereadores'):
            camaras[ibge] = entry
            salvos += 1
    if salvos:
        print(f'  {salvos} camaras preservadas do JSON anterior (TSE nao respondeu)')
    return camaras


def main():
    print('1/2 mapeamento TSE<->IBGE...')
    tse_map = load_tse_ibge_map()
    print(f'  {len(tse_map)} municipios PR')
    print('2/2 vereadores eleitos (TSE)...')
    cods = sorted(tse_map)
    with ThreadPoolExecutor(max_workers=8) as pool:
        res = list(pool.map(fetch_camara, cods))
    camaras = {}
    for cod, r in zip(cods, res):
        if r and r[1]:
            vagas, vereadores = r
            camaras[tse_map[cod]] = {'vagas': vagas, 'vereadores': vereadores}
    camaras = merge_previous(camaras)
    total = sum(len(c['vereadores']) for c in camaras.values())
    incompletas = [i for i, c in camaras.items() if c['vagas'] and len(c['vereadores']) != c['vagas']]
    print(f'  {len(camaras)} camaras, {total} vereadores; vagas != eleitos em {len(incompletas)}: {incompletas[:10]}')
    out = {
        'fonte': 'TSE, resultados oficiais das eleições municipais de 2024 (mandato 2025-2028)',
        'nota': 'Eleitos em 2024; não reflete licenças, cassações nem suplentes que assumiram depois.',
        'municipios': dict(sorted(camaras.items())),
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'OK -> {OUT} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
