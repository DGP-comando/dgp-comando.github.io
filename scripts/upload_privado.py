"""Sobe data/privado/* para o bucket privado datageo-privado (Supabase Storage).

O front le esses arquivos por /privado/<nome> (dgFetchData), so com usuario
liberado. Subpastas viram prefixo no bucket (data/privado/caf/x.json ->
caf/x.json). Rodar depois de regerar qualquer um deles; com argumentos, so os
caminhos (relativos a data/privado) que comecam por eles:
  SUPABASE_SERVICE_ROLE_KEY=... py -3 scripts/upload_privado.py [caf-municipios.json caf/ ...]

A copia do usuario externo (externo/) fica CONGELADA (Avner, 2026-12-13): quem
compara duas versoes descobre a familia que entrou ou saiu. So com --externo ela
e regerada e sobe; sem a flag, externo/ nao e tocado nem enviado:
  SUPABASE_SERVICE_ROLE_KEY=... py -3 scripts/upload_privado.py --externo
"""
import mimetypes
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

SUPABASE_URL = os.environ.get('DATAGEO_SUPABASE_URL', 'https://fialxjcsgywvvuxjxcly.supabase.co')
PASTA = Path(__file__).resolve().parents[1] / 'data' / 'privado'
BUCKET = 'datageo-privado'
# Gravados pelas Edge Functions do c2 (de hora em hora): uma cópia local
# (ex.: gerada para QA) nunca sobrescreve o arquivo vivo.
DO_SERVIDOR = {'servidores-idr.json'}
# Saída de scripts/build_resumos_externos.mjs (RESUMOS): o que o externo pode ler.
EXTERNO_PERMITIDOS = {
    'caf-municipios.json', 'caf-pj-municipios.json', 'adapar-exploracoes-municipios.json',
    'susaf-pr.json', 'indicadores-municipios.json', 'getec-urs-municipios.json',
}


def resumos_externos():
    """Regera data/privado/externo/ (resumos do usuário externo, com supressão de
    célula pequena), que sobe junto para o bucket em externo/."""
    raiz = PASTA.parents[1]
    subprocess.run(['node', str(raiz / 'scripts' / 'build_resumos_externos.mjs')], check=True, cwd=raiz)
    print('data/privado/externo/ regerado.')
    # externo/ é a única pasta que o usuário externo lê (migration 060): só os
    # resumos conhecidos sobem para lá; arquivo estranho ali barra o upload.
    estranhos = sorted(p.name for p in (PASTA / 'externo').iterdir() if p.name not in EXTERNO_PERMITIDOS)
    if estranhos:
        sys.exit(f'data/privado/externo/ tem arquivo fora da lista: {estranhos}')


def sobe(rel, externo, filtro):
    """rel: caminho relativo a data/privado. externo/ só sobe com --externo (e
    então inteiro); com --externo sem filtro, só externo/. O resto segue o filtro."""
    if rel.name in DO_SERVIDOR:
        return False
    if rel.parts[0] == 'externo':
        return externo
    if externo and not filtro:
        return False
    return not filtro or any(rel.as_posix().startswith(f) for f in filtro)


def main():
    key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY') or sys.exit('SUPABASE_SERVICE_ROLE_KEY ausente')
    externo = '--externo' in sys.argv[1:]
    filtro = [a for a in sys.argv[1:] if a != '--externo']
    if externo:
        resumos_externos()
    arquivos = sorted(p for p in PASTA.rglob('*') if p.is_file() and sobe(p.relative_to(PASTA), externo, filtro))
    if not arquivos:
        sys.exit(f'nada em {PASTA}')
    for p in arquivos:
        # .json.gz sobe como gzip (guess_type diria application/json): o front descomprime.
        tipo = {'.geojson': 'application/geo+json', '.gz': 'application/gzip'}.get(p.suffix) or mimetypes.guess_type(p.name)[0]
        req = urllib.request.Request(
            f'{SUPABASE_URL}/storage/v1/object/{BUCKET}/{p.relative_to(PASTA).as_posix()}',
            data=p.read_bytes(),
            method='POST',
            headers={
                'apikey': key,
                'Authorization': f'Bearer {key}',
                'Content-Type': tipo or 'application/octet-stream',
                'x-upsert': 'true',
                'Cache-Control': 'max-age=300',
            },
        )
        with urllib.request.urlopen(req, timeout=120) as r:
            print(f'{p.relative_to(PASTA).as_posix()}: {p.stat().st_size // 1024} KB -> HTTP {r.status}')


if __name__ == '__main__':
    main()
