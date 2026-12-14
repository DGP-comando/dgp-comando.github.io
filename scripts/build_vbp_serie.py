"""Gera public/data/vbp-serie-municipios.json: VBP total por municipio nos
ultimos 10 anos (SEAB/DERAL via o repo irmao vbp-parana), para o grafico de
barras da ficha (municipio, regional e estado somam a mesma serie).

R$ correntes de cada ano, sem deflacionar (como o VBP da ficha).

Uso: python scripts/build_vbp_serie.py
Rodar de novo quando o vbp-parana ganhar um ano novo.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VBP = ROOT.parent / 'vbp-parana/dashboard/public/data'
OUT = ROOT / 'public' / 'data' / 'vbp-serie-municipios.json'
N_ANOS = 10


def main():
    anos = sorted(int(m.group(1)) for p in VBP.glob('detailed_municipio_*.json')
                  if (m := re.fullmatch(r'detailed_municipio_(\d{4})\.json', p.name)))[-N_ANOS:]
    serie = {}
    for i, ano in enumerate(anos):
        for row in json.loads((VBP / f'detailed_municipio_{ano}.json').read_text(encoding='utf-8')):
            ibge = str(row.get('cod') or '')
            val = float(row.get('v') or 0)
            if not re.fullmatch(r'41\d{5}', ibge) or not val:
                continue
            serie.setdefault(ibge, [0.0] * len(anos))[i] += val
    out = {
        'fonte': 'SEAB/DERAL, VBP via vbp-parana (R$ correntes)',
        'anos': anos,
        'municipios': {k: [round(v) for v in vals] for k, vals in sorted(serie.items())},
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(serie)} municipios, anos {anos[0]}-{anos[-1]} -> {OUT} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
