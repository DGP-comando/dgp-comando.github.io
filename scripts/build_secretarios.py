#!/usr/bin/env python3
"""Secretários do executivo: estado (Quem é quem) e municípios (TCE-PR).

Saída: public/data/secretarios-pr.json
  estado:      [{cargo, nome}]  de https://www.parana.pr.gov.br/Pagina/Quemequem
  municipios:  {ibge: [{secretaria, nome, mes}]}

Municípios: não existe base aberta com o CARGO de secretário municipal. O
que há é o ORDENADOR DE DESPESA de cada órgão nos empenhos que o município
envia ao TCE-PR (SIM-AM), publicados no Portal Informação para Todos:
  https://pit.tce.pr.gov.br/Arquivos/{ANO}/{ANO}_{IBGE6}_Despesa.zip
Para cada órgão do executivo com "SECRETARIA" no nome, fica o ordenador do
mês de competência mais recente. Em geral é o secretário; pode ser servidor
com delegação, e quando é o próprio prefeito (mesmo ordenador do gabinete /
executivo) a linha é descartada. A ficha chama de "ordenador de despesa".
Só nome e órgão: o CPF (mascarado) e os valores não entram.

Uso:  py -3 scripts/build_secretarios.py [ano]
"""

import html
import io
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_municipios_info import fetch, title_pt  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'data' / 'secretarios-pr.json'
ANO = int(sys.argv[1]) if len(sys.argv) > 1 else date.today().year
PIT = 'https://pit.tce.pr.gov.br/Arquivos/{ano}/{ano}_{ibge6}_Despesa.zip'
QUEMEQUEM = 'https://www.parana.pr.gov.br/Pagina/Quemequem'
# Referências a caracteres de controle (&#1; &#x1F;) que alguns municípios
# mandam e que o XML 1.0 proíbe: o parser recusa o arquivo inteiro.
REF_INVALIDA = re.compile(rb'&#(?:x0*(?:[0-8bcef]|1[0-9a-f])|0*(?:[0-8]|1[124-9]|2[0-9]|3[01]));', re.I)
CARGO_ESTADO = re.compile(r'^(Secret[áa]ri[oa] de Estado|Chefe d[ae] |Procurador-Geral do Estado)')


def sem_acento(s: str) -> str:
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn').upper().strip()


def secretarios_estado() -> list[dict]:
    # O portal do governo devolve uma página de desafio anti-robô ao urllib;
    # o curl recebe a página normal.
    import subprocess
    raw = subprocess.run(['curl', '-s', '--max-time', '60', QUEMEQUEM], capture_output=True, check=True).stdout
    txt = raw.decode('utf-8', errors='replace') if isinstance(raw, bytes) else raw
    txt = re.sub(r'<script.*?</script>|<style.*?</style>', '', txt, flags=re.S | re.I)
    linhas = [l.strip() for l in html.unescape(re.sub(r'<[^>]+>', '\n', txt)).split('\n') if l.strip()]
    out = []
    for i, l in enumerate(linhas[:-1]):
        if CARGO_ESTADO.match(l):
            out.append({'cargo': l, 'nome': linhas[i + 1]})
    return out


def list_events(dados: bytes):
    """Atributos de cada <Empenho>, em fluxo (o XML de Curitiba passa de 100 MB)."""
    out = []
    for _, el in ET.iterparse(io.BytesIO(dados)):
        if el.tag == 'Empenho':
            out.append({k: el.attrib.get(k, '') for k in ('nmEntidade', 'cdOrgao', 'nmOrgao', 'nmOrdernador', 'nrMesCompetencia')})
        el.clear()
    return out


def secretarios_municipio(ibge7: str) -> list[dict] | None:
    url = PIT.format(ano=ANO, ibge6=ibge7[:6])
    try:
        raw = fetch(url, timeout=180)
    except Exception as e:  # noqa: BLE001 - um município sem arquivo não derruba os outros
        print(f'  {ibge7}: {e}', file=sys.stderr)
        return None
    if not raw or len(raw) < 10_000:
        return None
    zf = zipfile.ZipFile(io.BytesIO(raw))
    nome_xml = next((n for n in zf.namelist() if n.endswith('_Empenho.xml')), None)
    if not nome_xml:
        return None
    # (cdOrgao) -> {nmOrgao, ordenadores: {nome: (mes, n)}}
    orgaos: dict[str, dict] = {}
    dados = REF_INVALIDA.sub(b' ', zf.read(nome_xml))
    try:
        eventos = list_events(dados)
    except ET.ParseError as e:
        print(f'  {ibge7}: XML inválido ({e})', file=sys.stderr)
        return None
    if True:
        for el in eventos:
            a = el
            if not sem_acento(a.get('nmEntidade', '')).startswith('MUNICIPIO DE'):
                continue
            nome = (a.get('nmOrdernador') or '').strip()
            if not nome:
                continue
            o = orgaos.setdefault(a.get('cdOrgao', ''), {'nm': a.get('nmOrgao', '').strip(), 'ord': {}})
            mes = int(a.get('nrMesCompetencia') or 0)
            m0, n0 = o['ord'].get(nome, (0, 0))
            o['ord'][nome] = (max(m0, mes), n0 + (1 if mes >= m0 else 0))
    if not orgaos:
        return None

    def atual(o):
        return max(o['ord'].items(), key=lambda kv: (kv[1][0], kv[1][1]))

    # Ordenadores do gabinete / executivo: em geral o prefeito.
    chefes = {sem_acento(atual(o)[0]) for o in orgaos.values()
              if re.search(r'EXECUTIVO|GABINETE|PREFEIT', sem_acento(o['nm']))}
    lista = []
    for cd, o in sorted(orgaos.items()):
        nm = sem_acento(o['nm'])
        if 'SECRETARIA' not in nm or 'FUNDO' in nm:
            continue
        nome, (mes, _) = atual(o)
        if sem_acento(nome) in chefes:
            continue
        lista.append({'secretaria': title_pt(o['nm']), 'nome': title_pt(nome), 'mes': mes})
    return lista


def main():
    info = json.loads((ROOT / 'public' / 'data' / 'municipios-info.json').read_text(encoding='utf-8'))
    ibges = sorted(info['municipios'])
    estado = secretarios_estado()
    print(f'estado: {len(estado)} cargos')
    anterior = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    municipios = {}
    with ThreadPoolExecutor(6) as ex:
        for ibge, lista in zip(ibges, ex.map(secretarios_municipio, ibges)):
            if lista is None and ibge in anterior.get('municipios', {}):
                lista = anterior['municipios'][ibge]   # TCE fora do ar: mantém o último
            if lista:
                municipios[ibge] = lista
    n = sum(len(v) for v in municipios.values())
    print(f'municípios: {len(municipios)} com secretarias, {n} ordenadores')
    OUT.write_text(json.dumps({
        'gerado': date.today().isoformat(),
        'ano': ANO,
        'fonteEstado': 'Governo do Paraná · Quem é quem (parana.pr.gov.br)',
        'fonteMunicipios': f'TCE-PR · Portal Informação para Todos, empenhos {ANO} (SIM-AM)',
        'notaMunicipios': 'Ordenador de despesa de cada secretaria no mês mais recente enviado ao TCE: '
                          'em geral o secretário, pode ser servidor com delegação.',
        'estado': estado,
        'municipios': municipios,
    }, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{OUT.name}: {OUT.stat().st_size / 1e3:.0f} KB')


if __name__ == '__main__':
    main()
