"""Copia os bairros cadastrados no Automatiza (Montes Claros) para o Supabase: usado pelo formulário de pedido
do WhatsApp pra sugerir o bairro com a grafia certinha (e, com o CEP, montar a sugestão de endereço).

Roda no SV-MATRIZ como tarefa agendada (ver LEIA-ME.md), poucas vezes por dia — a lista muda muito pouco.
Configuração: o mesmo config.ini dos outros robôs desta pasta.
"""
import configparser
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

import pymysql

AQUI = os.path.dirname(os.path.abspath(__file__))
CODIGO_CIDADE_MONTES_CLAROS = 2742


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "sincronizar_bairros.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def enviar(url, token, corpo):
    dados = json.dumps(corpo).encode("utf-8")
    req = urllib.request.Request(url, data=dados, method="POST",
                                 headers={"Content-Type": "application/json", "x-sync-token": token})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read() or b"{}")


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config.ini"), encoding="utf-8"):
        log("config.ini não encontrado (copie config.ini.exemplo e preencha)")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]

    rodada = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    con = pymysql.connect(host=cfg["mysql"]["host"], port=int(cfg["mysql"].get("port", "3306")),
                          user=cfg["mysql"]["user"], password=cfg["mysql"]["password"],
                          database=cfg["mysql"].get("database", "automatiza"), charset="utf8mb4")
    bairros = []
    with con.cursor() as cur:
        cur.execute("select Codigo, bairDescricao, bairTaxa_Entrega from bairro"
                    " where Situacao = 'ATIVO' and Codigo_Cidade = %s", (CODIGO_CIDADE_MONTES_CLAROS,))
        for codigo, nome, taxa in cur:
            bairros.append({"codigo": int(codigo), "nome": (nome or "").strip(), "taxa_entrega": float(taxa or 0)})
    con.close()
    if not bairros:
        log("o Automatiza não devolveu nenhum bairro; nada foi enviado")
        return 3
    resultado = enviar(destino, token, {"rodada": rodada, "bairros": bairros})
    log(f"ok: {len(bairros)} bairros enviados; {resultado.get('apagados', 0)} removidos")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # registra e devolve código de erro para a tarefa agendada
        log(f"ERRO: {e}")
        sys.exit(1)
