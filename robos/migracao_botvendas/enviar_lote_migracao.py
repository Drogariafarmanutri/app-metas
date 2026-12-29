"""Envia ao Supabase os lotes de migração do BotVendas já preparados (puxados "na mão", pela sessão do
navegador, já que o BotVendas bloqueia login automático com captcha — ver migrar_clientes_botvendas.py).

Roda no SV-MATRIZ como tarefa agendada (a cada 2 minutos, por exemplo). Não fala com o BotVendas, só lê os
arquivos .json da pasta `lotes_pendentes` (cada um já no formato que a função `wa-sync-migracao-botvendas`
espera: {"numero_id": "...", "contatos": [...]}) e envia pro Supabase. Lote enviado com sucesso vai pra
`lotes_enviados`; se der erro, fica em `lotes_pendentes` pra tentar nas próximas rodadas.
Configuração: reaproveita o config_migracao_botvendas.ini (só usa a seção [supabase]).
"""
import configparser
import json
import os
import shutil
import urllib.error
import urllib.request
from datetime import datetime

AQUI = os.path.dirname(os.path.abspath(__file__))
PENDENTES = os.path.join(AQUI, "lotes_pendentes")
ENVIADOS = os.path.join(AQUI, "lotes_enviados")


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "enviar_lote_migracao.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config_migracao_botvendas.ini"), encoding="utf-8"):
        log("config_migracao_botvendas.ini não encontrado")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-migracao-botvendas"
    token = cfg["supabase"]["sync_token"]

    os.makedirs(PENDENTES, exist_ok=True)
    os.makedirs(ENVIADOS, exist_ok=True)

    arquivos = sorted(f for f in os.listdir(PENDENTES) if f.endswith(".json"))
    if not arquivos:
        return 0

    for nome in arquivos:
        caminho = os.path.join(PENDENTES, nome)
        try:
            with open(caminho, "r", encoding="utf-8") as f:
                corpo = f.read()
            req = urllib.request.Request(
                destino, data=corpo.encode("utf-8"), method="POST",
                headers={"Content-Type": "application/json", "x-sync-token": token},
            )
            with urllib.request.urlopen(req, timeout=60) as r:
                resposta = json.loads(r.read() or b"{}")
            shutil.move(caminho, os.path.join(ENVIADOS, nome))
            log(f"{nome}: ok — contatos={resposta.get('contatos')} mensagens={resposta.get('mensagens')} "
                f"erros={resposta.get('erros')}")
        except urllib.error.HTTPError as e:
            log(f"{nome}: falhou HTTP {e.code}: {e.read().decode(errors='replace')[:300]} (fica pendente)")
        except Exception as e:
            log(f"{nome}: falhou: {e} (fica pendente)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
