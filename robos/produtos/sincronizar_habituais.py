"""Produtos que cada cliente costuma comprar (Automatiza -> Supabase), só para quem já conversou com o bot.

Roda no SV-MATRIZ a cada 30 minutos (ver LEIA-ME.md). Só LÊ o MySQL do Automatiza. Usa o mesmo config.ini do robô de produtos.
Regras: olha os últimos 12 meses; só entram produtos comprados em pelo menos 2 vendas diferentes; telefone que pertence a mais de
um cliente (ou ao "BALCAO") é ignorado, para nunca mostrar compras de outra pessoa.
"""
import configparser
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime

import pymysql

AQUI = os.path.dirname(os.path.abspath(__file__))


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "sincronizar_habituais.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def chamar(url, token, corpo):
    req = urllib.request.Request(url, data=json.dumps(corpo).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json", "x-sync-token": token})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read().decode(errors='replace')}")


def chave(tel):
    d = re.sub(r"\D", "", str(tel or ""))
    return d[-8:] if len(d) >= 8 else None  # últimos 8 dígitos: funciona com ou sem DDD e 9º dígito


SQL_ITENS = (
    "select i.Codigo_Mercadoria, max(i.itvmDescricao_Mercadoria), count(distinct v.Codigo, v.filiCodigo) as compras, max(v.vendData) "
    "from venda v join itens_venda_mercadoria i on i.Codigo_Venda = v.Codigo and i.filiCodigo_Venda = v.filiCodigo "
    "where v.Codigo_Cliente = %s and v.vendData >= date_sub(now(), interval 12 month) "
    "and (v.Situacao is null or v.Situacao not like 'CANCEL%%') "
    "group by i.Codigo_Mercadoria having compras >= 2 order by compras desc, max(v.vendData) desc limit 10"
)


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config.ini"), encoding="utf-8"):
        log("config.ini não encontrado")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]
    pend = chamar(destino, token, {"habituais_pendentes": True}).get("telefones", [])
    if not pend:
        log("nada a atualizar")
        return 0
    con = pymysql.connect(host=cfg["mysql"]["host"], port=int(cfg["mysql"].get("port", "3306")), user=cfg["mysql"]["user"],
                          password=cfg["mysql"]["password"], database=cfg["mysql"].get("database", "automatiza"),
                          charset="utf8mb4", read_timeout=120)
    donos = {}  # últimos 8 dígitos -> conjunto de clientes
    with con.cursor() as cur:
        cur.execute("select integration_id, phone1, phone2, phone3 from view_botvendas_cliente where integration_id <> 1")
        for cod, *fones in cur.fetchall():
            for f in fones:
                k = chave(f)
                if k:
                    donos.setdefault(k, set()).add(cod)
        saida = []
        for tel in pend:
            clientes = donos.get(chave(tel), set())
            itens = []
            if len(clientes) == 1:
                cod = next(iter(clientes))
                cur.execute(SQL_ITENS, (cod,))
                for pid, nome, compras, ultima in cur.fetchall():
                    itens.append({"product_id": int(pid), "nome": (nome or "").split(",")[0].strip('" '), "compras": int(compras),
                                  "ultima": ultima.strftime("%Y-%m-%d") if ultima else ""})
            saida.append({"telefone": tel, "itens": itens})
    con.close()
    for i in range(0, len(saida), 100):
        chamar(destino, token, {"habituais": saida[i:i + 100]})
    log(f"ok: {len(saida)} telefones conferidos, {sum(1 for s in saida if s['itens'])} com histórico")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"ERRO: {e}")
        sys.exit(1)
