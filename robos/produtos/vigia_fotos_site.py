"""Alerta na Farmanutri TV se a wa-site-fotos (robô que envia as fotos de produto pro site) parar de funcionar.

Roda no SV-MATRIZ a cada 10 minutos (ver LEIA-ME.md), independente do Vigia dos Robôs principal: em vez de mexer
no status_robos.json dele (que é reescrito inteiro a cada rodada e apagaria o que eu gravasse), este robô escreve
o próprio arquivo, status_fotos_site.json, direto na pasta da TV (T:\\www\\vigia). O vigia.html foi ajustado para
ler os dois arquivos e juntar os alertas na mesma faixa vermelha.

Consulta a saúde que a própria wa-site-fotos grava no Supabase (wa_config, chave "site_fotos_saude"), exposta
de leitura pela wa-sync-produtos ({"tv_alerta": true} -> campo "fotos_site"). Mesmo config.ini do
sincronizar_fotos.py (seção [supabase]).

Configuração extra (opcional), seção [vigia] do config.ini:
  pasta_tv = T:\\www\\vigia          (padrão; onde fica o status_robos.json)
  minutos_sem_sucesso = 90          (padrão; alerta se faz tanto tempo sem rodada "ok")
  falhas_seguidas = 3               (padrão; alerta se falhar tantas vezes seguidas)
"""
import configparser
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "vigia_fotos_site.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def consultar(url, token):
    corpo = json.dumps({"tv_alerta": True}).encode("utf-8")
    req = urllib.request.Request(url, data=corpo, method="POST",
                                 headers={"Content-Type": "application/json", "x-sync-token": token})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b"{}")


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config.ini"), encoding="utf-8"):
        log("config.ini não encontrado (copie config.ini.exemplo e preencha)")
        return 2
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]
    pasta_tv = cfg["vigia"]["pasta_tv"] if cfg.has_section("vigia") and cfg["vigia"].get("pasta_tv") else r"T:\www\vigia"
    minutos_limite = int(cfg["vigia"]["minutos_sem_sucesso"]) if cfg.has_section("vigia") and cfg["vigia"].get("minutos_sem_sucesso") else 90
    falhas_limite = int(cfg["vigia"]["falhas_seguidas"]) if cfg.has_section("vigia") and cfg["vigia"].get("falhas_seguidas") else 3

    agora = datetime.now(timezone.utc)
    try:
        r = consultar(destino, token)
    except Exception as e:
        log(f"não consegui consultar a wa-sync-produtos: {e}")
        status, detalhe = "falha", f"não consegui consultar o Supabase: {e}"
    else:
        saude = r.get("fotos_site")
        if not saude:
            status, detalhe = "atencao", "a wa-site-fotos ainda não rodou nenhuma vez"
        else:
            falhas = int(saude.get("falhas_seguidas") or 0)
            ultimo_sucesso = saude.get("ultimo_sucesso")
            idade_min = None
            if ultimo_sucesso:
                try:
                    idade_min = (agora - datetime.fromisoformat(ultimo_sucesso.replace("Z", "+00:00"))).total_seconds() / 60
                except ValueError:
                    idade_min = None
            if falhas >= falhas_limite:
                status = "falha"
                detalhe = f"{falhas} falha(s) seguida(s); último erro: {saude.get('ultimo_erro') or '?'}"
            elif ultimo_sucesso is None:
                status = "falha"
                detalhe = "nunca rodou com sucesso"
            elif idade_min is not None and idade_min > minutos_limite:
                status = "falha"
                detalhe = f"sem rodada com sucesso há {round(idade_min)} min (último erro: {saude.get('ultimo_erro') or '-'})"
            else:
                status = "ok"
                detalhe = f"ok há {round(idade_min)} min" if idade_min is not None else "ok"

    saida = {
        "gerado_em": agora.astimezone().isoformat(timespec="seconds"),
        "itens": [{
            "nome": "Fotos do site (BOTFARMANUTRI)",
            "status": status,
            "detalhe": detalhe,
            "desde": None,
            "tv": True,
        }],
    }
    destino_arquivo = os.path.join(pasta_tv, "status_fotos_site.json")
    try:
        tmp = destino_arquivo + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(saida, f, ensure_ascii=False, indent=2)
        os.replace(tmp, destino_arquivo)
    except OSError as e:
        log(f"não consegui gravar {destino_arquivo}: {e}")
        return 1
    log(f"status={status} detalhe={detalhe}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"ERRO: {e}")
        sys.exit(1)
