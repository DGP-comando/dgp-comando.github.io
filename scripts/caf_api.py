"""CAF coletada do sistema do MDA (caf.mda.gov.br, /api/ufpa/<id>/detalhar) no formato da extração.

A coleta roda no navegador logado (script de console, fora do repositório) e grava
`caf-detalhes-NNN.json`: {chave: {n | k+cpf, dados | erro}}. Aqui cada cadastro vira
linhas com as MESMAS colunas dos CSVs da extração (ler25), para o build_caf.py
trocar as famílias recoletadas e acrescentar as novas sem mudar o resto do cálculo.

Emissor (entidade e cadastrador) não vem no /detalhar: fica o da extração; para
CAF nova, a entidade é o IDR (a lista veio do relatório "CAFs gerados" do IDR) e o
cadastrador é o "Nome Emissor" desse relatório.
"""
import csv
import json
import re
from pathlib import Path
from typing import Any

import pandas as pd

IDR_CNPJ = '75234757000149'
IDR_NOME = 'INSTITUTO DE DESENVOLVIMENTO RURAL DO PARANA - IAPAR-EMATER'

# Rótulos que mudaram no CAF 3 -> os da extração (os agregados contam por eles).
CARACT = {'Quilombola': 'Quilombo', 'Povos Indígenas': 'Terra Indígena'}
TERRENO = {'Pesca Artesanal': 'Pescador Artesanal', 'Aquicultura (Cultivos aquáticos)': 'Aquicultor',
           'Silvicultura': 'Silvicultor', 'Extrativismo': 'Extrativista'}


def curto(numero) -> str:
    """'PR112026.01.005191815CAF' -> '5191815' (o nr_caf da extração)."""
    m = re.search(r'(\d+)(?:CAF)?$', str(numero).strip())
    return str(int(m.group(1))) if m else ''


def _d(o: Any, *ch: str, default: Any = '') -> Any:
    for c in ch:
        o = o.get(c) if isinstance(o, dict) else None
    return default if o is None else o


def _membro(caf: str, m: dict) -> dict:
    pf = m.get('pessoaFisica') or {}
    doc = (pf.get('docIdentificacao') or [{}])[0] or {}
    tel = _d((pf.get('telefones') or [{}])[0], 'telefone', default={})
    return {
        'nr_caf': caf, 'nr_cpf': pf.get('cpf') or '', 'nm_pessoa_fisica': pf.get('nome') or '',
        'dt_nascimento': (pf.get('dataNascimento') or '')[:10], 'nm_sexo': _d(pf, 'sexo', 'nome'),
        'nm_mae': pf.get('nomeMae') or '', 'nm_social': pf.get('nomeSocial') or '',
        'nm_tipo_estado_civil': _d(pf, 'estadoCivil', 'descricao'), 'nm_tipo_etnia': _d(pf, 'etnia', 'nome'),
        'nm_nacionalidade': _d(pf, 'nacionalidade', 'nome'),
        'cd_municipio': _d(pf, 'codigoMunicipio', 'codigoMunicipio'), 'sg_uf': _d(pf, 'codigoMunicipio', 'siglaUf'),
        'nm_municipio': _d(pf, 'codigoMunicipio', 'nome'),
        'nr_documento': doc.get('numeroDocumento') or '', 'nm_emissor_orgao': doc.get('orgaoEmissor') or '',
        'sg_uf.1': doc.get('uf') or '',
        'nm_tipo_membro_familiar': _d(m, 'tipoMembro', 'nome'),
        'ds_tipo_escolaridade': _d(pf, 'escolaridade', 'descricao'), 'ds_email': pf.get('email') or '',
        'st_trabalha_ufpr': 'true' if m.get('trabalhaUfpr') else 'false',
        'nr_telefone': tel.get('numero') or '', 'ds_tipo_telefone': _d(tel, 'tipoTelefone', 'descricao'),
    }


def _areas(caf: str, d: dict) -> list:
    out, vistos = [], set()
    for r in d.get('responsaveisArea') or []:
        a = r.get('areaImovel') or {}
        if not a or a.get('id') in vistos or a.get('ativo') is False or a.get('excluido'):
            continue
        vistos.add(a.get('id'))
        resp = _d(r, 'pessoaResponsavel', 'pessoaFisica', default={}) or r.get('pessoaFisicaProprietario') or {}
        out.append({
            'nr_caf': caf, 'ds_tipo_area': _d(a, 'tipoArea', 'descricao'),
            'ds_tipo_unidade_medida': _d(a, 'unidadeMedida', 'nome'), 'nr_area': str(a.get('area') or ''),
            'cd_municipio': _d(a, 'codigoMunicipio', 'codigoMunicipio'), 'sg_uf': _d(a, 'codigoMunicipio', 'siglaUf'),
            'nm_municipio': _d(a, 'codigoMunicipio', 'nome'), 'ds_tipo_localizacao_area': _d(a, 'localizacao', 'descricao'),
            'nr_cpf': resp.get('cpf') or '', 'nm_pessoa_fisica': resp.get('nome') or '',
            'ds_condicao_dominio': _d(r, 'condicaoDominio', 'descricao'),
            'st_imovel_principal': 'true' if a.get('imovelPrincipal') else 'false',
            'nr_latitude': str(a.get('latitude') or ''), 'nr_longitude': str(a.get('longitude') or ''),
        })
    return out


def _rendas(caf: str, d: dict) -> list:
    return [{
        'nr_caf': caf, 'categoria_renda': _d(r, 'tipoRenda', 'origemRenda', 'descricao').upper(),
        'ds_tipo_renda': _d(r, 'tipoRenda', 'descricao'), 'ds_produto': _d(r, 'produto', 'descricao'),
        'vl_renda_auferida': str(r.get('rendaAuferida') or 0), 'vl_renda_estimada': str(r.get('rendaEstimada') or 0),
    } for r in d.get('rendas') or [] if not r.get('excluido')]


def familia(d: dict, emissor: dict) -> dict:
    """Um cadastro da API -> linhas de cada tabela da extração."""
    caf = curto(_d(d, 'caf', 'numeroCaf') or d.get('numeroCaf'))
    e = _d(d, 'enderecoPessoa', 'endereco', default={})
    membros = [m for m in d.get('membrosUfpr') or [] if not m.get('excluido')]
    contratados = [f for f in d.get('funcionariosUfpr') or [] if not f.get('dataExclusao')]
    return {
        'dados': {'nr_caf': caf, 'dt_criacao': (d.get('dataPrimeiraAtivacao') or d.get('dataCriacao') or '')[:10],
                  'dt_atualizacao': (d.get('dataAtualizacao') or '')[:10], 'dt_validade': (d.get('dataValidade') or '')[:10],
                  'pronaf': sorted({x.strip() for x in (d.get('enquadramentos') or '').split(',') if x.strip()}),
                  'nr_cnpj': emissor.get('cnpj', ''), 'nm_razao_social': emissor.get('nome', ''),
                  'nm_usuario': emissor.get('usuario', ''),
                  'ds_situacao_unidade_familiar': _d(d, 'tipoSituacao', 'descricao')},
        'membros': [_membro(caf, m) for m in membros],
        'esp': {'nr_caf': caf, 'nm_tipo_terreno_ufpr': TERRENO.get(t := _d(d, 'tipoTerreno', 'descricao'), t),
                'nm_caracterizacao_area': CARACT.get(c := _d(d, 'caracterizacaoArea', 'descricao'), c)},
        'end': {'nr_caf': caf, 'nr_cep': e.get('cep') or '', 'cd_municipio': _d(e, 'codigoMunicipio', 'codigoMunicipio'),
                'sg_uf': _d(e, 'codigoMunicipio', 'siglaUf'), 'nm_municipio': _d(e, 'codigoMunicipio', 'nome'),
                'ds_logradouro': e.get('logradouro') or '', 'nr_logradouro': str(e.get('numero') or ''),
                'ds_referencia': e.get('referencia') or '', 'ds_complemento': e.get('complemento') or ''},
        'areas': _areas(caf, d),
        'mo': {'nr_caf': caf, 'familiar': str(sum(1 for m in membros if m.get('trabalhaUfpr'))),
               'contratada': str(len(contratados))},
        'prod': _rendas(caf, d),
    }


def emissores_gerados(pasta: Path) -> dict:
    """nr_caf -> nome do técnico, dos CSVs do relatório 'CAFs gerados' (todos do IDR)."""
    out = {}
    for f in sorted(pasta.glob('cafs_*.csv')):
        linhas = f.read_text(encoding='utf-8-sig').splitlines()[1:]  # 1a linha é o título
        for r in csv.DictReader(linhas):
            if r.get('CAF'):
                out[curto(r['CAF'])] = r.get('Nome Emissor') or ''
    return out


def ler_api(pasta: Path, gerados: dict, antigos: pd.DataFrame):
    """Tabelas no formato de ler25() com as famílias coletadas, e o resumo da coleta.

    `antigos`: o `dados` da extração (índice nr_caf), de onde sai o emissor.
    """
    t = {k: [] for k in ('dados', 'membros', 'esp', 'end', 'areas', 'mo', 'prod')}
    stat = {'arquivos': 0, 'ok': 0, 'erros': {}}
    vistos = set()
    for f in sorted(pasta.glob('caf-detalhes-*.json')):
        stat['arquivos'] += 1
        for item in json.loads(f.read_text(encoding='utf-8')).values():
            d = item.get('dados')
            if not d:
                stat['erros'][item.get('erro', '?')] = stat['erros'].get(item.get('erro', '?'), 0) + 1
                continue
            caf = curto(_d(d, 'caf', 'numeroCaf') or d.get('numeroCaf'))
            if caf in vistos:
                continue
            vistos.add(caf)
            if caf in antigos.index:
                a = antigos.loc[caf]
                em = {'cnpj': a.nr_cnpj, 'nome': a.nm_razao_social, 'usuario': a.nm_usuario}
            else:
                em = {'cnpj': IDR_CNPJ, 'nome': IDR_NOME, 'usuario': gerados.get(caf, '')}
            for k, v in familia(d, em).items():
                (t[k].extend if isinstance(v, list) else t[k].append)(v)
            stat['ok'] += 1
    df = {k: pd.DataFrame(v, dtype=object) for k, v in t.items()}
    for k in ('dados', 'esp', 'end', 'mo'):
        df[k] = df[k].set_index('nr_caf') if len(df[k]) else df[k]
    return df, stat


def _demo():
    assert curto('PR112026.01.005191815CAF') == '5191815' and curto(5191815) == '5191815'
    d = {'caf': {'numeroCaf': 5191815}, 'tipoSituacao': {'descricao': 'ATIVA'}, 'enquadramentos': 'V, B',
         'caracterizacaoArea': {'descricao': 'Quilombola'}, 'tipoTerreno': {'descricao': 'Pesca Artesanal'},
         'membrosUfpr': [{'trabalhaUfpr': True, 'tipoMembro': {'nome': 'Pessoa responsável pela UFPA (declarante)'},
                          'pessoaFisica': {'nome': 'JOÃO ÇÉ', 'cpf': '01234567890', 'escolaridade': {'descricao': 'x'}}},
                         {'excluido': True, 'pessoaFisica': {}}],
         'funcionariosUfpr': [{'dataExclusao': None}],
         'responsaveisArea': [{'areaImovel': {'id': 'a', 'area': '2.5', 'imovelPrincipal': True, 'unidadeMedida': {'nome': 'ha'}}},
                              {'areaImovel': {'id': 'a'}}],
         'rendas': [{'rendaAuferida': 100, 'tipoRenda': {'origemRenda': {'descricao': 'Renda do estabelecimento agropecuário'}},
                     'produto': {'descricao': 'Soja'}}]}
    f = familia(d, {})
    assert f['dados']['pronaf'] == ['B', 'V'] and f['esp']['nm_caracterizacao_area'] == 'Quilombo'
    assert f['esp']['nm_tipo_terreno_ufpr'] == 'Pescador Artesanal'
    assert len(f['membros']) == 1 and f['membros'][0]['nm_pessoa_fisica'] == 'JOÃO ÇÉ'
    assert len(f['areas']) == 1 and f['mo'] == {'nr_caf': '5191815', 'familiar': '1', 'contratada': '1'}
    assert f['prod'][0]['categoria_renda'].startswith('RENDA DO')


_demo()
