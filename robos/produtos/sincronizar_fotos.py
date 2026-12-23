"""Copia as fotos dos produtos do Automatiza para o Supabase (para o atendente enviar a foto junto com o preço).

Roda no SV-MATRIZ uma vez por dia (ver LEIA-ME.md). Só LÊ o MySQL do Automatiza; nada é gravado nele.
Só envia fotos novas ou alteradas (compara o md5 da imagem com o que já está no Supabase).

Fonte das fotos, por ordem:
  1) a foto do Automatiza, se for uma foto de verdade (a maioria dos produtos tem só o ícone cinza de "sem foto",
     imagem pequena, menos de 5 KB);
  2) a foto do site da Farmanutri (https://drogariafarmanutri.com.br/img/<código>.webp), para os produtos do catálogo
     que o site já publica com foto;
  3) nenhuma: o ícone cinza NÃO vai para o Supabase (e é apagado de lá), para o robô responder só com texto e preço.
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
MIN_REAL = 5000    # imagem do Automatiza com menos bytes que isso é o ícone cinza de "sem foto" (não há nada entre 5 e 6 KB)
MARCA_SITE = "site:v1"  # "hash" guardado para foto vinda do site (mude o v1 para forçar baixar tudo de novo)
SITE_PADRAO = "https://drogariafarmanutri.com.br"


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


def planejar(guardado, automatiza, ids_site, ids_catalogo):
    """Decide o que fazer. `automatiza`: {código: (md5, bytes)} só de quem tem imagem lá.

    Devolve (reais, do_site, apagar):
      reais    - códigos com foto de verdade no Automatiza que são novos ou mudaram;
      do_site  - códigos sem foto de verdade no Automatiza, com foto no site, que ainda não vieram do site;
      apagar   - códigos cujo ícone cinza está guardado no Supabase e que não têm foto em lugar nenhum.

    Fotos cadastradas manualmente por um atendente (tela de atendimento, hash começando com "manual:") nunca
    entram em `do_site` nem em `apagar`: só uma foto de verdade do Automatiza (lista `reais`) pode substituir uma
    foto manual; o robô nunca apaga nem troca por uma foto genérica do site.
    """
    reais_todas = {c: h for c, (h, n) in automatiza.items() if n >= MIN_REAL}
    reais = [c for c, h in reais_todas.items() if guardado.get(c) != h]
    manual = {c for c, h in guardado.items() if h.startswith("manual:")}
    candidatos = [c for c in ids_site if c in ids_catalogo and c not in reais_todas and c not in manual]
    do_site = [c for c in candidatos if guardado.get(c) != MARCA_SITE]
    apagar = [c for c, h in guardado.items() if h != MARCA_SITE and c not in reais_todas and c not in ids_site and c not in manual]
    return reais, do_site, apagar


def ids_do_site(base):
    """Códigos dos produtos que o site publica com foto (catalogo.json). Falhou: devolve None (nada é apagado)."""
    try:
        req = urllib.request.Request(base + "/catalogo.json", headers={"User-Agent": "RoboFotosFarmanutri"})
        with urllib.request.urlopen(req, timeout=120) as r:
            j = json.loads(r.read())
        return {int(p["id"]) for p in j["produtos"] if p.get("img")}
    except Exception as e:
        log(f"site indisponível ({e}); fotos do site e limpeza do ícone cinza ficam para a próxima rodada")
        return None


def baixar_do_site(base, codigo):
    req = urllib.request.Request(f"{base}/img/{codigo}.webp", headers={"User-Agent": "RoboFotosFarmanutri"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config.ini"), encoding="utf-8"):
        log("config.ini não encontrado (copie config.ini.exemplo e preencha)")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]
    site = cfg["site"]["url"].rstrip("/") if cfg.has_section("site") and cfg["site"].get("url") else SITE_PADRAO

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
        cur.execute("select distinct product_id from view_botvendas_produto")
        catalogo = {int(c[0]) for c in cur.fetchall()}
        cur.execute("select Codigo, md5(mercImagem), length(mercImagem) from mercadoria where mercImagem is not null "
                    "and length(mercImagem) > 0 and Codigo in (select distinct product_id from view_botvendas_produto)")
        automatiza = {int(c): (h, int(n)) for c, h, n in cur.fetchall()}
    todas = {c: h for c, (h, n) in automatiza.items()}
    site_ids = ids_do_site(site)
    novas, do_site, apagar = planejar(guardado, automatiza, site_ids or set(), catalogo)
    if site_ids is None:   # sem o site não dá para saber quem tem foto lá: não apaga nada
        do_site, apagar = [], []
    iconos = sum(1 for n in (v[1] for v in automatiza.values()) if n < MIN_REAL)
    log(f"{len(automatiza)} produtos com imagem no Automatiza ({iconos} são o ícone cinza); "
        f"{len(novas)} fotos reais novas ou alteradas; {len(do_site or [])} do site; {len(apagar)} ícones a apagar")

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

    # 4) produtos sem foto de verdade no Automatiza, mas com foto no site
    do_site_ok = 0
    for n, codigo in enumerate(do_site, 1):
        try:
            jpg = para_jpeg(baixar_do_site(site, codigo))
            r = enviar(destino, token, {"fotos": [{"product_id": codigo, "hash": MARCA_SITE, "jpg": base64.b64encode(jpg).decode()}]})
            do_site_ok += r.get("gravadas", 0)
        except Exception as e:
            falhas += 1
            log(f"foto do site do produto {codigo} ignorada: {e}")
        if n % 500 == 0:
            log(f"andamento (site): {do_site_ok} enviadas de {len(do_site)}")

    # 5) ícone cinza guardado e sem foto em lugar nenhum: apaga, para o robô responder só com texto
    apagadas = 0
    for i in range(0, len(apagar), 200):
        r = enviar(destino, token, {"remover": apagar[i:i + 200]})
        apagadas += r.get("removidas", 0)
    log(f"ok: {enviadas} fotos do Automatiza e {do_site_ok} do site enviadas; {apagadas} ícones apagados; {falhas} ignoradas")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"ERRO: {e}")
        sys.exit(1)
