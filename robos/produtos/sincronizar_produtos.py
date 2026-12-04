"""Copia produtos, preços e estoque do Automatiza para o Supabase (consulta do atendente no WhatsApp).

Roda no SV-MATRIZ como tarefa agendada (ver LEIA-ME.md). Só LÊ o MySQL do Automatiza; nada é gravado nele.
Configuração: arquivo config.ini ao lado deste script (modelo: config.ini.exemplo).
"""
import configparser
import json
import os
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone

import pymysql

AQUI = os.path.dirname(os.path.abspath(__file__))
LOTE = 500


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "sincronizar_produtos.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def normalizar(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())


def enviar(url, token, corpo):
    dados = json.dumps(corpo).encode("utf-8")
    req = urllib.request.Request(url, data=dados, method="POST",
                                 headers={"Content-Type": "application/json", "x-sync-token": token})
    for tentativa in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 409):  # erro nosso: repetir não adianta
                raise RuntimeError(f"HTTP {e.code}: {e.read().decode(errors='replace')}")
            erro = e
        except Exception as e:  # rede
            erro = e
        log(f"falha ao enviar (tentativa {tentativa}/3): {erro}")
        time.sleep(3 * tentativa)
    raise RuntimeError(f"não foi possível enviar: {erro}")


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
                          database=cfg["mysql"].get("database", "automatiza"), charset="utf8mb4",
                          cursorclass=pymysql.cursors.SSCursor, read_timeout=300)
    total = 0
    lote = []
    with con.cursor() as cur:
        # Não lê a coluna Description (textos enormes de bula) — não precisamos dela.
        cur.execute("select product_id, ean, title, shop_id, price, price_promo, quantity, drug_stripe, "
                    "retencaoreceita, laboratorio from view_botvendas_produto")
        for pid, ean, titulo, shop, preco, promo, qtd, tarja, receita, labo in cur:
            preco = float(preco) if preco is not None else None
            promo = float(promo) if promo is not None else None
            if promo is not None and (promo <= 0 or (preco is not None and promo >= preco)):
                promo = None
            lote.append({
                "product_id": pid, "shop_id": shop, "ean": ean, "titulo": (titulo or "").strip(),
                "laboratorio": (labo or "").strip() or None, "preco": preco, "preco_promo": promo,
                "estoque": float(qtd) if qtd is not None else 0, "tarja": (tarja or "").strip() or None,
                "receita": str(receita or "").upper().startswith("S"),
                "busca": normalizar(f"{titulo} {labo} {ean}"),
            })
            if len(lote) >= LOTE:
                enviar(destino, token, {"rodada": rodada, "itens": lote})
                total += len(lote)
                lote = []
    con.close()
    if lote:
        enviar(destino, token, {"rodada": rodada, "itens": lote})
        total += len(lote)
    if total == 0:
        log("o Automatiza não devolveu nenhum produto; nada foi encerrado")
        return 3
    fim = enviar(destino, token, {"rodada": rodada, "fim": True, "total": total})
    log(f"ok: {total} linhas enviadas; {fim.get('apagados', 0)} removidas do catálogo")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # registra e devolve código de erro para a tarefa agendada
        log(f"ERRO: {e}")
        sys.exit(1)
