"""Manda para a tela de logística as tele-entregas lançadas no Automatiza (venda direta e BotVendas).

Chamado pelo enviar_pedidos.py a cada rodada (1 minuto). Só LÊ o Automatiza: a baixa da tele-entrega continua com o caixa.
Os pedidos do BOTFARMANUTRI não passam por aqui (já estão na logística). Só envia o que mudou desde a última vez.
Opcional no config_pedidos.ini:
  [entregas]
  desde = 2027-01-02               ; não envia entregas lançadas antes deste dia
  ignorar_entregadores = 96,142,143,159   ; IFOOD, RYD, MERCADO LIVRE e 99 (serviços de fora, não são entregadores da rede)
"""
import hashlib
import json
import os
import time
from datetime import date, datetime, timedelta

AQUI = os.path.dirname(os.path.abspath(__file__))
ESTADO = os.path.join(AQUI, "entregas_enviadas.json")
DIAS = 7  # janela acompanhada (mesma da função wa_entregas_pendentes)
LOTE = 200
ESPERA_ERRO = 600  # depois de uma falha, tenta de novo em 10 minutos

SQL = (
    "select t.filiCodigo, t.Codigo, t.Situacao, t.entrData_Lancamento, t.entrData_Finalizacao, t.entrTroco, t.entrObservacao, t.entrTelefone, t.entrEndereco, "
    "t.Codigo_Funcionario_Entregador, f.funcNome_, f.Codigo_Atividade, v.Codigo, v.filiCodigo, v.Situacao, v.vendPlataforma, v.vendTotal_Pagar, "
    "e.enecResponsavel, e.enecEndereco, e.enecNumero, e.enecCEP, e.enecComplemento, e.enecPonto_Referencia, e.enecTelefone, "
    "b.bairDescricao, c.cidaDescricao, c.cidaUF, cl.Codigo, cl.clieNome_RazaoSocial "
    "from tele_entrega t join venda v on v.Codigo = t.Codigo_Venda and v.filiCodigo = t.filiCodigo_Venda "
    "left join funcionario f on f.Codigo = t.Codigo_Funcionario_Entregador "
    "left join endereco_entrega_cliente e on e.Codigo = t.Codigo_Endereco_Entrega_Cliente and e.filiCodigo = t.filiCodigo_Endereco_Entrega_Cliente "
    "left join bairro b on b.Codigo = e.Codigo_Bairro left join cidade c on c.Codigo = b.Codigo_Cidade "
    "left join cliente cl on cl.Codigo = v.Codigo_Cliente "
    "where t.entrData_Lancamento >= %s and coalesce(v.vendPlataforma, '') <> 'BOTFARMANUTRI'")


def limpo(v):
    return " ".join("".join(c if c >= " " else " " for c in str(v or "")).split())


def quando(d):
    """Hora do Automatiza (Montes Claros, sem horário de verão). Datas de 1900/2001 são o "vazio" dele."""
    return f"{d:%Y-%m-%dT%H:%M:%S}-03:00" if isinstance(d, datetime) and d.year > 2001 else None


def montar(r, ignorar):
    """Uma linha do Automatiza -> o que vai para a logística. 'fora': cancelada ou com serviço de fora (RYD, 99...)."""
    (fil, cod, sit, lanc, fim, troco, obs, tel, end_txt, ent, ent_nome, ativ, venda, fil_venda, venda_sit, plataforma, total,
     resp, rua, numero, cep, compl, refer, tel_end, bairro, cidade, uf, cli, cli_nome) = r
    base = {"filial": int(fil), "codigo": int(cod)}
    if sit == "CANCELADO" or venda_sit != "ATIVO" or ativ != 1 or int(ent or 0) in ignorar:
        return {**base, "fora": True}
    cep = "".join(c for c in str(cep or "") if c.isdigit())
    cidade = limpo(cidade)
    # Alguns bairros estão cadastrados no Automatiza em outra cidade: com CEP daqui (394...) ou sem CEP, a rota é em Montes Claros.
    if not cidade or len(cep) != 8 or cep.startswith("394"):
        cidade, uf = "Montes Claros", "MG"
    return {**base, "venda_codigo": int(venda), "plataforma": limpo(plataforma) or "Automatiza",
            "nome": limpo(resp) or (limpo(cli_nome) if cli and int(cli) > 1 else "") or "Cliente",
            "telefone": limpo(tel) or limpo(tel_end), "rua": limpo(rua) or limpo(end_txt), "numero": limpo(numero), "bairro": limpo(bairro),
            "cidade": cidade, "uf": limpo(uf), "cep": cep if len(cep) == 8 else "", "complemento": limpo(compl), "referencia": limpo(refer),
            "observacao": limpo(obs), "valor": float(total or 0), "troco": float(troco or 0),
            "entregador_codigo": int(ent), "entregador": limpo(ent_nome), "lancado_em": quando(lanc),
            "finalizado_em": quando(fim) if sit == "CONCLUIDO" else None}


def marca(item):
    return hashlib.sha256(json.dumps(item, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def ler_estado():
    try:
        with open(ESTADO, encoding="utf-8") as f:
            e = json.load(f)
        return e if isinstance(e.get("marcas"), dict) else {"marcas": {}}
    except (OSError, ValueError, AttributeError):
        return {"marcas": {}}


def gravar_estado(e):
    tmp = ESTADO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(e, f)
    os.replace(tmp, ESTADO)


def sincronizar(cfg, conn, enviar, log, hoje=None):
    """enviar(corpo) manda ao Supabase e levanta erro se falhar. Devolve quantas entregas foram enviadas."""
    estado = ler_estado()
    if time.time() < estado.get("esperar_ate", 0):
        return 0
    desde = date.fromisoformat(cfg.get("entregas", "desde", fallback="2027-01-02").strip())
    ignorar = {int(x) for x in cfg.get("entregas", "ignorar_entregadores", fallback="96,142,143,159").replace(";", ",").split(",") if x.strip().isdigit()}
    inicio = max(desde, (hoje or date.today()) - timedelta(days=DIAS))
    cur = conn.cursor()
    cur.execute(SQL, [inicio])
    marcas = estado["marcas"]
    novas, mudou = {}, []
    for r in cur.fetchall():
        item = montar(r, ignorar)
        chave = f"{item['filial']}:{item['codigo']}"
        novas[chave] = marca(item)
        if marcas.get(chave) != novas[chave]:
            mudou.append(item)
    for i in range(0, len(mudou), LOTE):
        try:
            enviar({"entregas": mudou[i:i + LOTE]})
        except Exception:
            gravar_estado({"marcas": marcas, "esperar_ate": time.time() + ESPERA_ERRO})
            raise
    if mudou or novas.keys() != marcas.keys() or "esperar_ate" in estado:
        gravar_estado({"marcas": novas})
    if mudou:
        log(f"logística: {len(mudou)} entrega(s) do Automatiza enviada(s)")
    return len(mudou)
