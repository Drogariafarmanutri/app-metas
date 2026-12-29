"""Migra cadastro e histórico de conversas do BotVendas (farmanutri.botvendas.com) para o BOTFARMANUTRI.

Roda no SV-MATRIZ como tarefa agendada (ver LEIA-ME.md). Só LÊ o BotVendas; nada é alterado lá.
Configuração: arquivo config_migracao_botvendas.ini ao lado deste script (modelo: config_migracao_botvendas.ini.exemplo).

Como funciona:
- Faz login no BotVendas (sessão web, igual a um atendente logando pelo navegador) e pagina
  /clients/paginated-with-relations pra listar os clientes.
- Pra cada cliente novo: puxa o cadastro (nome, telefone) e TODO o histórico de /clients/{id}/messages,
  e grava no Supabase (função wa-sync-migracao-botvendas) como um contato + conversa "fechada" com as
  mensagens antigas, usando o telefone como chave (igual o BOTFARMANUTRI já reconhece clientes hoje).
- Pra cliente já migrado antes, só busca mensagens mais novas que a última vista (incremental).
- Guarda o progresso em checkpoint_migracao.json: pode parar e rodar de novo a qualquer hora, do
  jeito que parou, até o BotVendas ser desligado de vez.
- Respeita o limite de requisições do BotVendas (HTTP 429: espera o tempo que ele pedir).
"""
import configparser
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.cookiejar import CookieJar

AQUI = os.path.dirname(os.path.abspath(__file__))
CHECKPOINT = os.path.join(AQUI, "checkpoint_migracao.json")


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "migrar_clientes_botvendas.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def carregar_checkpoint():
    if os.path.exists(CHECKPOINT):
        with open(CHECKPOINT, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"proxima_pagina_lista": 1, "clientes": {}}


def salvar_checkpoint(cp):
    tmp = CHECKPOINT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cp, f, ensure_ascii=False, indent=0)
    os.replace(tmp, CHECKPOINT)


class SessaoBotVendas:
    """Login por formulário (como um atendente no navegador) + GET autenticado, com espera no 429."""

    def __init__(self, base_url, email, password):
        self.base = base_url.rstrip("/")
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.email = email
        self.password = password

    CABECALHOS = {
        "Accept": "text/html,application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                      "Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "pt-BR,pt;q=0.9",
    }

    def _get(self, path):
        req = urllib.request.Request(self.base + path, headers=self.CABECALHOS)
        with self.opener.open(req, timeout=30) as r:
            return r.read().decode("utf-8", "replace"), r.status

    @staticmethod
    def _atributos_input(tag_html):
        """Extrai name/value/type de uma tag <input ...>, em qualquer ordem dos atributos."""
        nome = re.search(r'\bname=["\']([^"\']+)["\']', tag_html)
        valor = re.search(r'\bvalue=["\']([^"\']*)["\']', tag_html)
        tipo = re.search(r'\btype=["\']([^"\']*)["\']', tag_html)
        return (nome.group(1) if nome else None, valor.group(1) if valor else "", (tipo.group(1) if tipo else "text").lower())

    def login(self):
        html, _ = self._get("/login")
        # pega só o <form>...</form> que tem um campo de senha (ignora busca/newsletter/outros forms da página)
        forms = re.findall(r'<form\b[^>]*>.*?</form>', html, re.I | re.S)
        form_html = next((f for f in forms if re.search(r'type=["\']password["\']', f, re.I)), None)
        if not form_html:
            raise RuntimeError("não encontrei o formulário de login (nenhum <form> com campo de senha) na página /login")

        abre = re.search(r'<form\b[^>]*>', form_html, re.I).group(0)
        m_acao = re.search(r'\baction=["\']([^"\']+)["\']', abre, re.I)
        acao = m_acao.group(1) if m_acao else "/login"

        campos, campo_email, campo_senha = {}, None, None
        for tag in re.findall(r'<input\b[^>]*/?>', form_html, re.I):
            nome, valor, tipo = self._atributos_input(tag)
            if not nome or tipo in ("submit", "button"):
                continue
            campos[nome] = valor
            if tipo == "password":
                campo_senha = nome
            elif tipo == "checkbox":
                campos.pop(nome, None)  # ex.: "lembrar-me" desmarcado — não envia
            elif campo_email is None and tipo in ("text", "email") and re.search(r'email|login|usuario|user', nome, re.I):
                campo_email = nome

        campos[campo_email or "email"] = self.email
        campos[campo_senha or "password"] = self.password

        corpo = urllib.parse.urlencode(campos).encode("utf-8")
        req = urllib.request.Request(
            acao if acao.startswith("http") else self.base + acao, data=corpo, method="POST",
            headers={**self.CABECALHOS, "Content-Type": "application/x-www-form-urlencoded",
                     "Referer": self.base + "/login"},
        )
        try:
            with self.opener.open(req, timeout=30) as r:
                final_url = r.geturl()
                pagina_final = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            corpo_erro = e.read().decode("utf-8", "replace")[:1500]
            log(f"login falhou (HTTP {e.code}); form action={acao!r}; campos enviados: {list(campos.keys())}; "
                f"início da resposta: {corpo_erro!r}")
            raise
        if "/login" in final_url:
            # procura uma mensagem de erro visível na página (ex.: "credenciais inválidas", erro de validação)
            texto = re.sub(r'<[^>]+>', ' ', pagina_final)
            texto = re.sub(r'\s+', ' ', texto).strip()
            pista = texto[:400]
            log(f"login voltou pra /login; form action={acao!r}; campo email usado={campo_email or 'email'}; "
                f"campo senha usado={campo_senha or 'password'}; campos enviados: {list(campos.keys())}; "
                f"início da página de volta: {pista!r}")
            raise RuntimeError(
                "login não confirmado (voltou pra /login) — veja o log (migrar_clientes_botvendas.log) pros detalhes; "
                "confira email/senha em config_migracao_botvendas.ini, ou me mande o log pra eu ajustar o script"
            )
        log(f"login ok ({self.email})")

    def api(self, path, tentativas=4):
        for i in range(1, tentativas + 1):
            try:
                req = urllib.request.Request(self.base + path, headers=self.CABECALHOS)
                with self.opener.open(req, timeout=30) as r:
                    return json.loads(r.read().decode("utf-8", "replace"))
            except urllib.error.HTTPError as e:
                if e.code == 401:
                    self.login()
                    continue
                if e.code == 429:
                    espera = 20
                    try:
                        corpo = json.loads(e.read().decode("utf-8", "replace"))
                        m = re.search(r"em (\d+) segundos", json.dumps(corpo))
                        if m:
                            espera = min(120, int(m.group(1)) + 2)
                    except Exception:
                        pass
                    log(f"limite de requisições do BotVendas, esperando {espera}s")
                    time.sleep(espera)
                    continue
                raise
        raise RuntimeError(f"não consegui chamar {path} após {tentativas} tentativas")


def telefone_do_cliente(cli):
    for rede in cli.get("social_networks") or []:
        ident = re.sub(r"\D", "", rede.get("identification") or "")
        if ident:
            if len(ident) <= 11:  # sem DDI -> assume Brasil
                ident = "55" + ident
            return ident
    return None


def enviar_lote(cfg, numero_id, contatos):
    if not contatos:
        return
    destino = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-migracao-botvendas"
    corpo = json.dumps({"numero_id": numero_id, "contatos": contatos}).encode("utf-8")
    req = urllib.request.Request(
        destino, data=corpo, method="POST",
        headers={"Content-Type": "application/json", "x-sync-token": cfg["supabase"]["sync_token"]},
    )
    for tentativa in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                resposta = json.loads(r.read() or b"{}")
                if resposta.get("erros"):
                    log(f"alguns contatos do lote deram erro: {resposta['erros']}")
                return resposta
        except urllib.error.HTTPError as e:
            if e.code in (400, 401):
                raise RuntimeError(f"HTTP {e.code} ao enviar lote: {e.read().decode(errors='replace')}")
            erro = e
        except Exception as e:
            erro = e
        log(f"falha ao enviar lote (tentativa {tentativa}/3): {erro}")
        time.sleep(3 * tentativa)
    raise RuntimeError(f"não consegui enviar o lote: {erro}")


def mensagens_do_cliente(sessao, cliente_id, apos_data=None):
    """Lista todas as mensagens do cliente (ou só as depois de apos_data, no modo incremental)."""
    todas, pagina, ultima_pagina = [], 1, 1
    while pagina <= ultima_pagina:
        j = sessao.api(f"/clients/{cliente_id}/messages?page={pagina}")
        ultima_pagina = j.get("last_page", 1)
        for m in j.get("data", []):
            data_msg = m.get("sent_at_UTC") or m.get("created_at_UTC") or m.get("sent_at") or m.get("created_at")
            if apos_data and data_msg and data_msg <= apos_data:
                continue
            todas.append({
                "bv_id": str(m.get("id")),
                "direcao": "entrada" if m.get("direction") == "received" else "saida",
                "texto": m.get("text"),
                "criado_em": data_msg,
            })
        pagina += 1
        time.sleep(0.2)
    return todas


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config_migracao_botvendas.ini"), encoding="utf-8"):
        log("config_migracao_botvendas.ini não encontrado (copie o .exemplo e preencha)")
        return 2

    numero_id = cfg["migracao"]["numero_id"]
    por_rodada = int(cfg["migracao"].get("clientes_por_rodada", "300"))
    cp = carregar_checkpoint()

    sessao = SessaoBotVendas(cfg["botvendas"]["base_url"], cfg["botvendas"]["email"], cfg["botvendas"]["password"])
    sessao.login()

    processados = 0
    pagina = cp["proxima_pagina_lista"]
    lote = []

    while processados < por_rodada:
        j = sessao.api(f"/clients/paginated-with-relations?limit=100&page={pagina}")
        clientes = j.get("data", [])
        if not clientes:
            # chegou ao fim da lista: recomeça da página 1 na próxima rodada (sincronização contínua)
            cp["proxima_pagina_lista"] = 1
            log("fim da lista de clientes; próxima rodada recomeça da página 1 (sincronização incremental)")
            break

        for cli in clientes:
            telefone = telefone_do_cliente(cli)
            if not telefone:
                continue
            cid = str(cli["id"])
            info = cp["clientes"].get(cid)
            apos = info.get("ultima_msg_data") if info else None
            try:
                msgs = mensagens_do_cliente(sessao, cli["id"], apos_data=apos)
            except Exception as e:
                log(f"erro ao buscar mensagens do cliente {cid}: {e}")
                continue

            if msgs or not info:
                lote.append({"telefone": telefone, "nome": cli.get("name"), "mensagens": msgs})
            nova_data = max([m["criado_em"] for m in msgs if m["criado_em"]], default=apos)
            cp["clientes"][cid] = {"ultima_msg_data": nova_data, "ultima_sync": datetime.now(timezone.utc).isoformat()}
            processados += 1

            if len(lote) >= 50:
                enviar_lote(cfg, numero_id, lote)
                lote = []
            if processados >= por_rodada:
                break
            time.sleep(0.2)

        pagina += 1
        cp["proxima_pagina_lista"] = pagina
        salvar_checkpoint(cp)

    if lote:
        enviar_lote(cfg, numero_id, lote)
    salvar_checkpoint(cp)
    log(f"rodada concluída: {processados} clientes processados")
    return 0


if __name__ == "__main__":
    sys.exit(main())
