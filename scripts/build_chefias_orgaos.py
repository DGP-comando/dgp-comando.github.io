#!/usr/bin/env python3
"""Chefias regionais da SEAB e da ADAPAR por município, para o topo da ficha.

Fontes (sites oficiais, dado institucional de servidor público em função):
  - SEAB, núcleo do município: regionalização "Núcleos Regionais da SEAB"
    do IPARDES (public/data/regionalizacoes/seab.geojson, lista de IBGEs).
  - SEAB, chefe do núcleo (nome, e-mail, telefone): seção "Núcleos
    Regionais" de https://www.agricultura.pr.gov.br/Pagina/Contatos, linha
    "Nome - Chefe" seguida de e-mail e telefone.
  - SEAB, endereço e telefone geral do núcleo: página de cada núcleo
    (https://www.agricultura.pr.gov.br/Pagina/Nucleo-Regional-de-X).
  - ADAPAR: as 22 páginas "Escritório Regional de X", relidas aqui com o
    parser de build_adapar_unidades.py (chefe, endereço, telefone do
    regional; escritórios locais com e-mail, telefone e a circunscrição, que
    liga cada município ao seu escritório local e regional).

Saída pública: public/data/chefias-orgaos-pr.json
  {geradoEm, fontes, seab: {nucleos: {nome: {...}}, municipios: {ibge: nome}},
   adapar: {regionais: {nome: {...}}, municipios: {ibge: {regional, local}}}}

Uso:  py -3 scripts/build_chefias_orgaos.py [--refresh]
HTML em data/cache/chefias-orgaos/ (reutilizado sem --refresh).
"""

from __future__ import annotations

import html
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

import build_adapar_unidades as adapar
from build_urs_programas import Base

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'data' / 'cache' / 'chefias-orgaos'
OUT = ROOT / 'public' / 'data' / 'chefias-orgaos-pr.json'
SEAB_REG = ROOT / 'public' / 'data' / 'regionalizacoes' / 'seab.geojson'
SEAB_CONTATOS = 'https://www.agricultura.pr.gov.br/Pagina/Contatos'
SEAB_NUCLEOS = 'https://www.agricultura.pr.gov.br/Pagina/Nucleos-Regionais'
UA = {'User-Agent': 'DataGeo PR (datageoparana.github.io) build_chefias_orgaos'}

# Título profissional que a ADAPAR põe antes do nome do chefe.
TITULO_PROF = re.compile(r'^(?:M[ée]dic[oa] Veterin[áa]ri[oa]|Engenheir[oa] Agr[ôo]nom[oa]|Eng\.?\s*Agr\.?|'
                         r'Zootecnista|Bi[óo]log[oa]|T[ée]cnic[oa] [A-Za-zÀ-ú ]+?)\s+', re.I)
# Grafias do site da ADAPAR que não batem com o IBGE.
ALIAS_ADAPAR = {'indianapolis': 'Indianópolis', 'tijuca do sul': 'Tijucas do Sul', 'rosario de ivai': 'Rosário do Ivaí',
                'mirasselva': 'Miraselva', 'santa cruz do monte castelo': 'Santa Cruz de Monte Castelo',
                'paulo frontim': 'Paulo Frontin'}
SEM_CHEFE = re.compile(r'^(?:[àa] definir|vago|-)?$', re.I)
EMAIL = re.compile(r'[\w.+-]+@[\w-]+(?:\.[\w-]+)+')
FONE = re.compile(r'\(?\d{2,3}\)?\s*\d{4,5}-?\d{4}')


def baixar(url: str, nome: str, refresh: bool) -> str:
    CACHE.mkdir(parents=True, exist_ok=True)
    arq = CACHE / f'{nome}.html'
    if arq.exists() and not refresh:
        return arq.read_text(encoding='utf-8')
    r = requests.get(url, headers=UA, timeout=60)
    r.raise_for_status()
    r.encoding = 'utf-8'
    arq.write_text(r.text, encoding='utf-8')
    time.sleep(0.5)
    return r.text


def linhas(trecho: str) -> list[str]:
    t = re.sub(r'<br\s*/?>', '\n', trecho, flags=re.I)
    t = re.sub(r'</?(p|div|h\d|li|tr|strong)[^>]*>', '\n', t, flags=re.I)
    t = html.unescape(re.sub(r'<[^>]+>', '', t)).replace('\xa0', ' ')
    return [re.sub(r'\s+', ' ', ln).strip() for ln in t.split('\n') if ln.strip()]


def chave(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


# ------------------------------------------------------------------ SEAB

def seab_chefes(pagina: str) -> dict[str, dict]:
    """{chave do núcleo: {chefe, email, telefone}} da seção Núcleos Regionais."""
    m = re.search(r'spoiler-title.*?N[úu]cleos Regionais\s*</div>\s*<div class="spoiler-content">(.*?)'
                  r'(?:<div class="spoiler">|</article>)', pagina, re.S)
    if not m:
        raise SystemExit('Contatos da SEAB: seção "Núcleos Regionais" não encontrada (página mudou?)')
    # Nome do núcleo em <strong>; o resto vira linhas.
    blocos = re.split(r'(?:<p>\s*)?<strong>([^<]+)</strong>(?:\s*</p>)?', m.group(1))
    out: dict[str, dict] = {}
    for nome, corpo in zip(blocos[1::2], blocos[2::2]):
        ls = linhas(corpo)
        for i, ln in enumerate(ls):
            c = re.match(r'^(.+?)\s*[-–]\s*Chefe\b\s*(\(?interin[oa]\)?)?', ln, re.I)
            if not c:
                continue
            # E-mail e telefone do chefe: só as linhas logo abaixo, até o próximo nome.
            seg = []
            for x in ls[i + 1:i + 4]:
                if not (EMAIL.search(x) or FONE.search(x)):
                    break
                seg.append(x)
            emails = [m.group(0) for m in map(EMAIL.search, seg) if m]
            fones = [m.group(0) for m in map(FONE.search, seg) if m]
            email, fone = (emails or [None])[0], (fones or [None])[0]
            out[chave(nome)] = {'chefe': c.group(1).strip(), 'interino': bool(c.group(2) or 'interin' in ln.lower()),
                                'email': email, 'telefone': fone}
            break
    return out


def seab_nucleo(pagina: str) -> dict:
    """Endereço e telefone geral da página do núcleo."""
    m = re.search(r'<article.*?</article>', pagina, re.S)
    ls = linhas(m.group(0) if m else pagina)
    end = next((re.sub(r'^Endere[çc]o\s*:?\s*', '', x) for x in ls if re.match(r'^Endere[çc]o', x, re.I)), None)
    if end == '' or end is None:
        i = next((k for k, x in enumerate(ls) if re.match(r'^Endere[çc]o', x, re.I)), None)
        end = ls[i + 1] if i is not None and i + 1 < len(ls) else None
    fone = next((x for x in ls if re.match(r'^(Telefone|Fone)', x, re.I)), None)
    tel = ', '.join(FONE.findall(fone)) if fone else None
    if fone and not tel:
        i = ls.index(fone)
        tel = ', '.join(FONE.findall(' '.join(ls[i + 1:i + 2]))) or None
    return {'endereco': end.strip(' :') or None if end else None, 'telefone': tel}


def build_seab(refresh: bool) -> dict:
    reg = json.loads(SEAB_REG.read_text(encoding='utf-8'))
    chefes = seab_chefes(baixar(SEAB_CONTATOS, 'seab-contatos', refresh))
    indice = baixar(SEAB_NUCLEOS, 'seab-nucleos', refresh)
    caminhos = set(re.findall(r'href="(?:https?://www\.agricultura\.pr\.gov\.br)?(/Pagina/Nucleo-Regional-de-[^"#?]+)"', indice))
    links = {chave(c.rsplit('Nucleo-Regional-de-', 1)[1].replace('-', ' ')): f'https://www.agricultura.pr.gov.br{c}'
             for c in caminhos}
    nucleos, municipios, falhas = {}, {}, []
    for f in reg['features']:
        nome = re.sub(r'^N[úu]cleo Regional de (Agricultura - )?', '', f['properties']['nome']).strip()
        k = chave(nome)
        ch = chefes.get(k)
        url = links.get(k)
        pag = seab_nucleo(baixar(url, f'seab-{k.replace(" ", "-")}', refresh)) if url else {}
        if not ch or not url:
            falhas.append(nome)
        nucleos[nome] = {
            'chefe': ch and ch['chefe'], 'interino': bool(ch and ch['interino']),
            'email': ch and ch['email'], 'telefoneChefe': ch and ch['telefone'],
            'endereco': pag.get('endereco'), 'telefone': pag.get('telefone'),
            'fonte': SEAB_CONTATOS, 'pagina': url,
        }
        for ibge in f['properties']['ibges']:
            municipios[str(ibge)] = nome
    if falhas:
        print('SEAB sem chefe ou sem página:', ', '.join(falhas), file=sys.stderr)
    return {'nucleos': nucleos, 'municipios': municipios}


# ------------------------------------------------------------------ ADAPAR

def nome_chefe(bruto: str | None) -> str | None:
    if not bruto or SEM_CHEFE.match(bruto.strip()):
        return None
    return TITULO_PROF.sub('', bruto.strip()).strip() or None


def municipios_da_circunscricao(txt: str, base: Base) -> tuple[list[str], list[str]]:
    partes = [p.strip(' .') for p in re.split(r',|\s+e\s+', txt or '') if p.strip(' .')]
    ok, falha = [], []
    for p in partes:
        m = base.municipio(ALIAS_ADAPAR.get(chave(p), p))
        (ok if m else falha).append(m[0] if m else p)
    return ok, falha


def build_adapar(refresh: bool, base: Base) -> dict:
    regionais, municipios, sem_mun = {}, {}, []
    for url in adapar.paginas_regionais(refresh):
        reg_nome = url.rsplit('Escritorio-Regional-de-', 1)[1]
        unidades = adapar.parse(adapar.baixar(url, reg_nome, refresh), '')
        sede = next((u for u in unidades if u['Tipo'] == 'Regional'), None)
        if not sede:
            print(f'ADAPAR sem escritório regional em {url}', file=sys.stderr)
            continue
        nome = sede['Nome']
        regionais[nome] = {
            'chefe': nome_chefe(sede.get('Chefe')), 'cargo': 'Chefe de Escritório Regional',
            'endereco': sede.get('Endereço'), 'telefone': sede.get('Telefone'), 'email': sede.get('E-mail'),
            'fonte': url,
        }
        for u in unidades:
            if u['Tipo'] != 'Local':
                continue
            local = {'nome': u['Nome'], 'endereco': u.get('Endereço'), 'telefone': u.get('Telefone'), 'email': u.get('E-mail')}
            ok, falha = municipios_da_circunscricao(u.get('Circunscrição') or u['Nome'], base)
            sem_mun += [f'{x} ({u["Nome"]})' for x in falha]
            for ibge in ok:
                municipios[ibge] = {'regional': nome, 'local': local}
    if sem_mun:
        print('ADAPAR, nomes da circunscrição sem IBGE:', '; '.join(sem_mun), file=sys.stderr)
    return {'regionais': regionais, 'municipios': municipios}


def main() -> None:
    refresh = '--refresh' in sys.argv
    base = Base()
    seab = build_seab(refresh)
    adp = build_adapar(refresh, base)
    todos = set(base.nome)
    print(f'SEAB: {len(seab["nucleos"])} núcleos, {sum(1 for v in seab["nucleos"].values() if v["chefe"])} com chefe, '
          f'{len(set(seab["municipios"]) & todos)}/{len(todos)} municípios')
    print(f'ADAPAR: {len(adp["regionais"])} regionais, {sum(1 for v in adp["regionais"].values() if v["chefe"])} com chefe, '
          f'{len(set(adp["municipios"]) & todos)}/{len(todos)} municípios')
    faltam = sorted(base.nome[c] for c in todos - set(adp['municipios']))
    if faltam:
        print('ADAPAR sem escritório:', ', '.join(faltam), file=sys.stderr)
    OUT.write_text(json.dumps({
        'geradoEm': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'fontes': {'seab': SEAB_CONTATOS, 'adapar': adapar.INDICE},
        'seab': seab, 'adapar': adp,
    }, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'-> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
