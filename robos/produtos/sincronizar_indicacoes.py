"""Copia a lista de "Produtos alternativos" cadastrada no Automatiza (Cadastro de Produtos > Produtos
alternativos) para o Supabase: usada na tela de atendimento pra sugerir ao vendedor o que indicar ao cliente,
com base no que já está na cesta dele (ex.: quem leva Sildenafila, oferecer Supravit).

Roda no SV-MATRIZ como tarefa agendada (ver LEIA-ME.md), poucas vezes por dia — o cadastro muda pouco.
Só manda indicação pra produto que está ATIVO no Automatiza (o produto da cesta pode estar inativo; o que
importa é o que seria indicado em cima dele, que precisa estar à venda).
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


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "sincronizar_indicacoes.log"), "a", encoding="utf-8") as f:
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
    indicacoes = []
    with con.cursor() as cur:
        cur.execute("select ma.Codigo_Mercadoria, ma.Codigo_Mercadoria_Alternativa, m.mercMercadoria"
                    " from mercadorias_alternativas ma"
                    " inner join mercadoria m on m.Codigo = ma.Codigo_Mercadoria_Alternativa"
                    " where m.Situacao = 'ATIVO'")
        for produto, indicado, nome in cur:
            indicacoes.append({"product_id": int(produto), "indicado_id": int(indicado), "indicado_nome": (nome or "").strip()})
    con.close()
    if not indicacoes:
        log("o Automatiza não devolveu nenhuma indicação; nada foi enviado")
        return 3
    resultado = enviar(destino, token, {"rodada": rodada, "indicacoes": indicacoes})
    log(f"ok: {len(indicacoes)} indicações enviadas; {resultado.get('apagados', 0)} removidas")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # registra e devolve código de erro para a tarefa agendada
        log(f"ERRO: {e}")
        sys.exit(1)
