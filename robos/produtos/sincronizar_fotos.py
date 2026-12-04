"""Copia as fotos dos produtos do Automatiza para o Supabase (para o atendente enviar a foto junto com o preço).

Roda no SV-MATRIZ uma vez por dia (ver LEIA-ME.md). Só LÊ o MySQL do Automatiza; nada é gravado nele.
Só envia fotos novas ou alteradas (compara o md5 da imagem com o que já está no Supabase).
Precisa da biblioteca Pillow:  pip install pillow
Configuração: o mesmo config.ini do sincronizar_produtos.py.
"""
import base64
import configparser
import gzip
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

import pymysql

try:
    from PIL import Image, ImageOps
except ImportError:
    print("Falta instalar o Pillow: abra o Prompt de Comando e digite  pip install pillow")
    sys.exit(4)

AQUI = os.path.dirname(os.path.abspath(__file__))
LOTE = 10          # fotos por envio
LADO = 640         # lado maior da foto, em pixels (nunca aumenta foto pequena)
QUALIDADE = 78


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "sincronizar_fotos.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def enviar(url, token, corpo):
    dados = json.dumps(corpo).encode("utf-8")
    req = urllib.request.Request(url, data=dados, method="POST",
                                 headers={"Content-Type": "application/json", "x-sync-token": token})
    erro = None
    for tentativa in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 409):
                raise RuntimeError(f"HTTP {e.code}: {e.read().decode(errors='replace')}")
            erro = e
        except Exception as e:
            erro = e
        log(f"falha ao enviar (tentativa {tentativa}/3): {erro}")
        time.sleep(3 * tentativa)
    raise RuntimeError(f"não foi possível enviar: {erro}")


def para_jpeg(bruto):
    """Imagem do Automatiza (JPEG, ou compactada em gzip) -> JPEG pequeno em bytes."""
    if bruto[:2] == b"\x1f\x8b":
        bruto = gzip.decompress(bruto)
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(bruto)))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        fundo = Image.new("RGB", im.size, (255, 255, 255))
        fundo.paste(im, mask=im.split()[-1])
        im = fundo
    else:
        im = im.convert("RGB")
    im.thumbnail((LADO, LADO))
    saida = io.BytesIO()
    im.save(saida, "JPEG", quality=QUALIDADE, optimize=True)
    return saida.getvalue()


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config.ini"), encoding="utf-8"):
        log("config.ini não encontrado (copie config.ini.exemplo e preencha)")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]

    # 1) o que já está no Supabase
    guardado, apos = {}, 0
    while True:
        r = enviar(destino, token, {"hashes": True, "apos": apos})
        itens = r.get("itens", [])
        for i in itens:
            guardado[int(i["product_id"])] = i["hash"]
        if len(itens) < 1000:
            break
        apos = int(itens[-1]["product_id"])

    # 2) md5 das fotos dos produtos do catálogo (o banco calcula; não baixa nada ainda)
    con = pymysql.connect(host=cfg["mysql"]["host"], port=int(cfg["mysql"].get("port", "3306")),
                          user=cfg["mysql"]["user"], password=cfg["mysql"]["password"],
                          database=cfg["mysql"].get("database", "automatiza"), charset="utf8mb4",
                          read_timeout=600)
    with con.cursor() as cur:
        cur.execute("select Codigo, md5(mercImagem) from mercadoria where mercImagem is not null "
                    "and length(mercImagem) > 0 and Codigo in (select distinct product_id from view_botvendas_produto)")
        todas = {int(c): h for c, h in cur.fetchall()}
    novas = [c for c, h in todas.items() if guardado.get(c) != h]
    log(f"{len(todas)} produtos com foto; {len(novas)} novas ou alteradas")

    # 3) baixa, converte e envia só as novas
    enviadas = falhas = 0
    for i in range(0, len(novas), LOTE):
        ids = novas[i:i + LOTE]
        with con.cursor() as cur:
            cur.execute("select Codigo, mercImagem from mercadoria where Codigo in (%s)" % ",".join(["%s"] * len(ids)), ids)
            linhas = cur.fetchall()
        fotos = []
        for codigo, bruto in linhas:
            try:
                fotos.append({"product_id": int(codigo), "hash": todas[int(codigo)],
                              "jpg": base64.b64encode(para_jpeg(bytes(bruto))).decode()})
            except Exception as e:
                falhas += 1
                log(f"foto do produto {codigo} ignorada: {e}")
        if fotos:
            r = enviar(destino, token, {"fotos": fotos})
            enviadas += r.get("gravadas", 0)
        if (i // LOTE) % 50 == 49:
            log(f"andamento: {enviadas} enviadas de {len(novas)}")
    con.close()
    log(f"ok: {enviadas} fotos enviadas; {falhas} ignoradas")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"ERRO: {e}")
        sys.exit(1)
