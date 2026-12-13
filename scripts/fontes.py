"""Fontes públicas que saem do ar: distinguir queda de quebra.

Portais do governo federal ficam fora do ar por semanas. Desde o alerta de
segurança de 21/10/2026 o SAGI/MDS redireciona toda URL para a página HTML
www.gov.br/mds/pt-br/avisos, e o portal de dados abertos da ANEEL recusa o TLS.
Sem tratamento, o build quebra (JSONDecodeError, timeout) e a pipeline fica
vermelha semanas a fio, escondendo falhas de verdade.

- `FonteIndisponivel`: a fonte não respondeu ou devolveu uma página de aviso.
  Uma API que responde em formato novo continua sendo erro.
- `get_json_sagi`: GET nas APIs abertas do SAGI que reconhece o aviso.
- `rodar`: envolve o main de cada script. Fonte fora do ar -> aviso no Actions,
  arquivo atual mantido, saída 0, e o próximo agendamento atualiza sozinho
  quando ela voltar. Parada há mais de `limite_dias`, volta a falhar.
"""
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request

UA = {'User-Agent': 'datageo-command/1.0 (build script)'}
# Fora do ar por mais que isso deixa de ser manutenção: a pipeline volta a falhar.
MAX_DIAS_PARADO = 90


class FonteIndisponivel(RuntimeError):
    pass


def get_json_sagi(url, timeout=120):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            final, tipo, corpo = r.geturl(), r.headers.get('Content-Type', ''), r.read()
    except urllib.error.HTTPError as e:
        if e.code < 500:  # 4xx: a API respondeu e recusou (endpoint ou parâmetro mudou)
            raise
        raise FonteIndisponivel(f'SAGI respondeu {e.code}: {e.reason}') from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise FonteIndisponivel(f'sem resposta do SAGI: {e}') from e
    if '/sagi/' not in final or 'html' in tipo.lower():
        raise FonteIndisponivel(f'SAGI redirecionou para {final} ({tipo or "sem Content-Type"})')
    return json.loads(corpo)


def dias_sem_atualizar(arquivo):
    """Dias desde o último commit do arquivo. Exige histórico completo (fetch-depth: 0)."""
    try:
        ts = subprocess.run(['git', 'log', '-1', '--format=%ct', '--', str(arquivo)],
                            capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return None
    return (time.time() - int(ts)) / 86400 if ts else None


def rodar(main, arquivo, fonte, limite_dias=MAX_DIAS_PARADO):
    try:
        main()
    except FonteIndisponivel as e:
        dias = dias_sem_atualizar(arquivo)
        idade = f' (dado de {dias:.0f} dias atrás)' if dias is not None else ''
        if dias is not None and dias > limite_dias:
            sys.exit(f'{fonte} indisponível há mais de {limite_dias} dias{idade}: {e}. '
                     'Hora de procurar outra fonte.')
        print(f'::warning title={fonte} indisponível::{e}. {arquivo.name} mantido{idade}.')
        sys.exit(0)
