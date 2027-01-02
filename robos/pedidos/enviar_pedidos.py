"""Grava no Automatiza os pedidos fechados no WhatsApp (BOTFARMANUTRI) e liberados pelo atendente.

Roda no SV-MATRIZ como tarefa agendada (a cada 1 minuto, ver LEIA-ME.md).
Fluxo: pede ao Supabase os pedidos liberados -> grava pedido_ecommerce + itens + pagamento (uma transação) -> informa o resultado.
Segurança contra pedido duplicado: o Supabase entrega cada pedido uma única vez (marca "enviando"); se algo falhar depois
de gravar, o pedido fica "enviando" no Supabase para conferência manual e NUNCA é gravado de novo sozinho.

Uso:
  python enviar_pedidos.py             grava os pedidos liberados
  python enviar_pedidos.py --conferir  só testa a conexão e as permissões do usuário do MySQL (não grava nada)
Configuração: config_pedidos.ini ao lado deste script (modelo: config_pedidos.ini.exemplo).
"""
import configparser
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP

import pymysql

AQUI = os.path.dirname(os.path.abspath(__file__))
OFFSET_CODIGO = 0  # peecCodigo_Ecommerce = id do pedido (sem prefixo: o Automatiza já separa BOTFARMANUTRI do BotVendas pelo parceiro/peecParceiro, não precisa de faixa de número reservada)
FORMAS = {"PIX": ("28", "PIX SICOB"), "CARTAO": ("3", "CARTAO"), "DINHEIRO": ("1", "DINHEIRO")}  # condição de pagamento do Automatiza
PENDENTES = os.path.join(AQUI, "resultados_pendentes.json")
VENDEDORES_MARCA = os.path.join(AQUI, "vendedores_ultima.txt")


def log(msg):
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha, flush=True)
    try:
        with open(os.path.join(AQUI, "enviar_pedidos.log"), "a", encoding="utf-8") as f:
            f.write(linha + "\n")
    except OSError:
        pass


def dinheiro(v):
    return Decimal(str(v or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def texto(v, n, maiusculo=False):
    """O banco é utf8 de 3 bytes: tira emojis e caracteres de controle; corta no tamanho da coluna."""
    s = "".join(c for c in str(v or "") if c >= " " and ord(c) <= 0xFFFF and c not in "\x7f")
    s = " ".join(s.split())
    return (s.upper() if maiusculo else s)[:n]


def fone_nacional(tel):
    """55 + DDD + número -> DDD + número com o 9 (o formato que o Automatiza guarda, 11 dígitos)."""
    d = "".join(c for c in str(tel or "") if c.isdigit())
    if d.startswith("55") and len(d) >= 12:
        d = d[2:]
    if len(d) == 10 and d[2] in "6789":
        d = d[:2] + "9" + d[2:]
    return d[:13]


def enviar(url, token, corpo):
    dados = json.dumps(corpo).encode("utf-8")
    req = urllib.request.Request(url, data=dados, method="POST", headers={"Content-Type": "application/json", "x-sync-token": token})
    erro = None
    for tentativa in range(1, 4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 409):
                raise RuntimeError(f"HTTP {e.code}: {e.read().decode(errors='replace')}")
            erro = e
        except Exception as e:
            erro = e
        log(f"falha ao falar com o Supabase (tentativa {tentativa}/3): {erro}")
        time.sleep(3 * tentativa)
    raise RuntimeError(f"Supabase indisponível: {erro}")


def achar_cliente(cur, cpf, fone):
    """Cliente do Automatiza pelo CPF ou pelo telefone (só se for único). Sem achar: 1 (BALCAO)."""
    cpf = "".join(c for c in str(cpf or "") if c.isdigit())
    if len(cpf) in (11, 14):
        cur.execute("select distinct integration_id from view_botvendas_cliente where cpf = %s limit 2", (cpf,))
        ids = [r[0] for r in cur.fetchall()]
        if len(ids) == 1:
            return ids[0]
    if len(fone) >= 10:
        cur.execute("select distinct integration_id from view_botvendas_cliente where phone1 = %s or phone2 = %s or phone3 = %s limit 2", (fone, fone, fone))
        ids = [r[0] for r in cur.fetchall()]
        if len(ids) == 1:
            return ids[0]
    return 1


def cpf_valido(cpf):
    d = "".join(c for c in str(cpf or "") if c.isdigit())
    if len(d) != 11 or len(set(d)) == 1:
        return None
    for n in (9, 10):
        soma = sum(int(d[i]) * (n + 1 - i) for i in range(n))
        if (soma * 10 % 11) % 10 != int(d[n]):
            return None
    return d


def criar_cliente(cur, p, fone, filial):
    """Cadastra no Automatiza o cliente novo que informou o CPF (nome do WhatsApp, telefone e endereço do pedido).
    Só cria quando não existe cliente com esse CPF nem esse telefone. Qualquer falha desfaz só o cadastro
    (savepoint) e o pedido segue como cliente 1 (BALCAO). Devolve o código do cliente ou None."""
    cpf = cpf_valido(p.get("cpf"))
    nome = texto(p.get("nome"), 100, True)
    if not cpf or not nome or len(fone) < 10:
        return None
    cur.execute("savepoint cadastro_cliente")
    try:
        cur.execute("select Codigo from cliente where clieCPF_CNPJ_ = %s limit 1", (cpf,))
        if cur.fetchone():
            return None  # já existe (achar_cliente não achou pela view: não duplica, o atendente resolve)
        cur.execute("select coalesce(max(auxCodigo), 0) + 1 from cliente")
        aux = int(cur.fetchone()[0])
        bairro = texto(p.get("bairro"), 100, True)
        cod_bairro = 1
        if bairro:
            cur.execute("select Codigo from bairro where upper(bairDescricao) = upper(%s) and Situacao = 'ATIVO' limit 1", (bairro,))
            r = cur.fetchone()
            if r:
                cod_bairro = int(r[0])
        cep = "".join(c for c in str(p.get("cep") or "") if c.isdigit())[:8]
        cur.execute(
            "insert into cliente (auxCodigo, filiCodigo, Codigo_Filial, clieNome_RazaoSocial, clieCPF_CNPJ_, clieTipo_IE, clieTipo_Pessoa, Codigo_Bairro,"
            " clieEndereco, clieNumero, cliePonto_Referencia, clieCEP, clieCelular, Codigo_Grupo_Cliente, clieData_Cadastro,"
            " Codigo_Programa_Fidelidade, clieCodigo_RM, clieInscricao_Braseg, clieObservacao)"
            " values (%s,1,%s,%s,%s,'N','F',%s,%s,%s,%s,%s,%s,4,%s,0,0,'',%s)",
            (aux, filial, nome.upper(), cpf, cod_bairro, texto(p.get("rua"), 100, True), texto(p.get("numero"), 10),
             texto(p.get("referencia"), 100), cep, fone, datetime.now().replace(microsecond=0), "Cadastrado pelo BOTFARMANUTRI"))
        codigo = cur.lastrowid
        if not codigo:
            raise RuntimeError("sem código de cliente")
        return int(codigo)
    except Exception as e:
        cur.execute("rollback to savepoint cadastro_cliente")
        log(f"cadastro de cliente não feito ({e}); pedido segue como cliente 1")
        return None


# A taxa de entrega é lançada como item (como os vendedores fazem): produto 53325 "ENTREGA 99", R$ 1,00 a unidade,
# quantidade = valor do frete em reais. Assim a venda sai como cupom (NFC-e); frete no campo Frete faria sair NF-e.
TAXA_ENTREGA_CODIGO = 53325
TAXA_ENTREGA_DESCRICAO = "ENTREGA 99"

# Para lojas diferentes da Matriz, o serviço do Automatiza que deveria transformar o pedido_ecommerce em pré-venda
# (SincronizadorEcommerce) só funciona para a filial 1. O robô NÃO cria a pré-venda remota diretamente: testamos à
# exaustão em 17/12/2026 (pedido 2453) e o Automatiza cancela sozinho qualquer pré-venda REMOTA/ATIVO criada por
# fora assim que ela é ligada a um Codigo_Pedido_Ecommerce ou tem os campos prveTele_* alterados (gatilho/processo
# de fundo não documentado). Em vez disso: o item fica registrado no pedido_ecommerce normalmente (conferência
# manual possível) e o robô avisa a loja de origem do estoque para confirmar a transferência pela tela do
# Automatiza ("Solicitar transferência de produtos"), que gera uma Nota Fiscal de transferência de verdade.


def gravar(conn, p, filial, canal, parceiro=0):
    """Grava um pedido numa transação. O carrinho é um só (um Pix, um total), mas cada item é faturado pela loja escolhida
    pelo vendedor (campo "l" do item = código da filial): sai um pedido do Automatiza por loja. Itens sem loja vão para a filial padrão.
    O frete e o troco ficam no pedido principal. Devolve (código do pedido principal, código do cliente, [{"filial", "codigo"}...],
    [{"filial_origem", "filial_destino", "itens"}...] com as transferências que precisam ser avisadas para lojas != Matriz)."""
    itens = p.get("itens") or []
    if not itens:
        raise ValueError("pedido sem itens")
    entrega = bool(p.get("entrega"))
    por_loja = {}
    for i in itens:
        por_loja.setdefault(int(i.get("l") or filial), []).append(i)
    principal = filial if filial in por_loja else sorted(por_loja)[0]
    ordem = [principal] + sorted(f for f in por_loja if f != principal)
    frete = dinheiro(p.get("frete")) if entrega else Decimal("0.00")
    total_geral = sum(dinheiro(i["p"]) * int(i["q"]) for i in itens) + frete
    if total_geral <= 0:
        raise ValueError("total inválido")
    forma = p.get("pagamento")
    if forma not in FORMAS:
        raise ValueError("forma de pagamento inválida")
    if not p.get("vendedor_id"):
        raise ValueError("sem vendedor")
    cond, nome_forma = FORMAS[forma]
    troco_para = dinheiro(p.get("troco_para")) if forma == "DINHEIRO" and p.get("troco_para") else None
    fone = fone_nacional(p.get("telefone"))
    agora = datetime.now().replace(microsecond=0)
    ref = texto(p.get("referencia"), 250)
    cur = conn.cursor()
    cliente = achar_cliente(cur, p.get("cpf"), fone)
    if cliente == 1:
        cliente = criar_cliente(cur, p, fone, principal) or 1
    nome = texto(p.get("nome"), 100, True) or "CLIENTE WHATSAPP"
    partes = []
    transferencias = []
    for k, fil in enumerate(ordem, 1):
        itens_p = por_loja[fil]
        liquido = sum(dinheiro(i["p"]) * int(i["q"]) for i in itens_p)
        tabela = sum(dinheiro(i.get("pt") or i["p"]) * int(i["q"]) for i in itens_p)
        desconto = max(Decimal("0"), tabela - liquido)
        frete_p = frete if fil == principal else Decimal("0.00")
        total = liquido + frete_p
        taxa_qtd = int(frete_p) if frete_p > 0 and frete_p == int(frete_p) and frete_p <= 99 else 0  # frete quebrado não cabe no item de R$ 1,00: segue no campo Frete
        frete_campo = Decimal("0.00") if taxa_qtd else frete_p
        obs = f"BOTFARMANUTRI #{p['id']}"
        if len(ordem) > 1:
            obs += f" - PARTE {k}/{len(ordem)} DO CARRINHO (total R$ {total_geral})"
        if troco_para and troco_para > total_geral and fil == principal:
            obs += f" - TROCO PARA R$ {troco_para}"
        troco_campo = troco_para if (troco_para and troco_para > total_geral and fil == principal and len(ordem) == 1) else total
        cur.execute(
            "insert into pedido_ecommerce (filiCodigo, Codigo_Cliente, Codigo_Vendedor, peecCodigo_Ecommerce, peecData_Cadastro, peecData_Atualizacao,"
            " peecCanal, peecParceiro, peecValor_Total, peecValor_Frete, peecValor_Desconto, peecUltimo_Evento, peecData_Entrega, peecNome_Cliente,"
            " peecTelefone_Cliente, peecEmail_Cliente, peecDocumento_Cliente, peecCep_Entrega, peecLogradouro_Entrega, peecNumero_Entrega,"
            " peecBairro_Entrega, peecCidade_Entrega, peecUF_Entrega, peecComplemento_Entrega, peecReferencia_Entrega, peecTroco_Pagamento,"
            " peecTransporte_Metodo, peecObservacoes_Entrega, Situacao, Status_Transmissao, Codigo_Parceiro_Ecommerce)"
            " values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (fil, cliente, int(p["vendedor_id"]), str(OFFSET_CODIGO + int(p["id"])), agora, agora, canal, canal, total, frete_campo, desconto, "Confirmado",
             agora.date(), nome, fone, "", "".join(c for c in str(p.get("cpf") or "") if c.isdigit())[:14] or " ",
             "".join(c for c in str(p.get("cep") or "") if c.isdigit())[:8], texto(p.get("rua"), 200, True), texto(p.get("numero"), 20),
             texto(p.get("bairro"), 100, True), texto(p.get("cidade"), 100, True) or "MONTES CLAROS", (texto(p.get("uf"), 2, True) or "MG"),
             texto(p.get("complemento"), 150), ref, troco_campo,
             "Delivery" if entrega else "Retirada", obs[:500], "ATIVO", "N", int(parceiro or 0)))
        codigo = cur.lastrowid
        if not codigo:
            raise RuntimeError("o Automatiza não devolveu o código do pedido")
        for i in itens_p:
            q = int(i["q"])
            valor_tab = dinheiro(i.get("pt") or i["p"])
            valor = dinheiro(i["p"])
            cur.execute(
                "insert into itens_pedido_ecommerce (Codigo_Pedido_Ecommerce, filiCodigo_Pedido_Ecommerce, Codigo_Mercadoria, itpeDescricao_Mercadoria,"
                " itpeQuantidade, itpeValor, itpeTotalProduto, itpeTotalFrete, itpeTotalDesconto, itpeTotalOutros, itpeTotalLiquido, itpeNome_Pbm, itpeNumero_Autorizacao)"
                " values (%s,%s,%s,%s,%s,%s,%s,0,%s,0,%s,'','')",
                (codigo, fil, int(i["id"]), texto(i["t"], 200), q, valor_tab, valor_tab * q, max(Decimal("0"), valor_tab - valor) * q, valor * q))
        if taxa_qtd:
            valor_taxa = Decimal(taxa_qtd)
            cur.execute(
                "insert into itens_pedido_ecommerce (Codigo_Pedido_Ecommerce, filiCodigo_Pedido_Ecommerce, Codigo_Mercadoria, itpeDescricao_Mercadoria,"
                " itpeQuantidade, itpeValor, itpeTotalProduto, itpeTotalFrete, itpeTotalDesconto, itpeTotalOutros, itpeTotalLiquido, itpeNome_Pbm, itpeNumero_Autorizacao)"
                " values (%s,%s,%s,%s,%s,1.00,%s,0,0,0,%s,'','')",
                (codigo, fil, TAXA_ENTREGA_CODIGO, TAXA_ENTREGA_DESCRICAO, taxa_qtd, valor_taxa, valor_taxa))
        cur.execute(
            "insert into itens_pedido_ecommerce_pagamento (Codigo_Pedido_Ecommerce, filiCodigo_Pedido_Ecommerce, ipepPagamento_Realizado, ipepCodigo_Condicao_Pagamento,"
            " ipepForma_Pagamento, ipepDescricao_Pagamento, ipepValor_Total, ipepQuantidade_Parcelas_Pagamento, ipepNSU_Pagamento, ipepBandeira_Pagamento,"
            " ipepGateway_Pagamento, ipepCodigo_Transacao_Pagamento) values (%s,%s,0,%s,%s,%s,%s,1,'','','custom-payment',%s)",
            (codigo, fil, cond, nome_forma, nome_forma, total, str(codigo)))
        if fil != 1:
            # O Automatiza só converte pedido_ecommerce em pré-venda sozinho para a filial 1 (SincronizadorEcommerce
            # com bug confirmado em 17/12/2026). Para as demais lojas, não dá pra criar a pré-venda por fora (ver
            # comentário acima de TAXA_ENTREGA_CODIGO): o pedido fica registrado e o chamador avisa a loja de
            # origem do estoque para confirmar a transferência.
            transferencias.append({"filial_origem": fil, "filial_destino": principal,
                                    "itens": [{"codigo": int(i["id"]), "descricao": i["t"], "quantidade": int(i["q"])} for i in itens_p]})
        partes.append({"filial": fil, "codigo": codigo})
    return partes[0]["codigo"], cliente, partes, transferencias


def conectar(cfg):
    return pymysql.connect(host=cfg["mysql"]["host"], port=int(cfg["mysql"].get("port", 3306)), user=cfg["mysql"]["user"],
                           password=cfg["mysql"]["password"], database=cfg["mysql"]["database"], charset="utf8", autocommit=False,
                           connect_timeout=15)


def conferir(cfg):
    conn = conectar(cfg)
    cur = conn.cursor()
    cur.execute("select current_user()")
    log(f"conectado como {cur.fetchone()[0]}")
    cur.execute("show grants")
    for (g,) in cur.fetchall():
        log("permissão: " + g.split(" IDENTIFIED")[0])
    cur.execute("select count(*) from view_botvendas_cliente")
    log(f"leitura ok (clientes na view: {cur.fetchone()[0]})")
    conn.close()
    return 0


def reenviar_pendentes(url, token):
    if not os.path.exists(PENDENTES):
        return
    try:
        pend = json.load(open(PENDENTES, encoding="utf-8"))
    except Exception:
        return
    restantes = []
    for r in pend:
        try:
            enviar(url, token, {"pedido_resultado": r})
            log(f"resultado pendente do pedido {r['id']} informado")
        except Exception as e:
            if "pedido_nao_esta_enviando" in str(e):
                continue
            restantes.append(r)
    if restantes:
        json.dump(restantes, open(PENDENTES, "w", encoding="utf-8"))
    else:
        os.remove(PENDENTES)


def informar(url, token, resultado):
    try:
        enviar(url, token, {"pedido_resultado": resultado})
    except Exception as e:
        log(f"não consegui informar o resultado do pedido {resultado['id']}: {e} (vai tentar de novo na próxima rodada)")
        pend = []
        if os.path.exists(PENDENTES):
            try:
                pend = json.load(open(PENDENTES, encoding="utf-8"))
            except Exception:
                pend = []
        pend.append(resultado)
        json.dump(pend, open(PENDENTES, "w", encoding="utf-8"))


def codigos_extras(cfg):
    """Códigos de funcionários do Automatiza que não saem na view (ex.: diretoria com permissão de vendas)."""
    bruto = cfg.get("pedidos", "vendedores_extras", fallback="")
    return sorted({int(x) for x in bruto.replace(";", ",").split(",") if x.strip().isdigit()})


def atualizar_vendedores(cfg, conn, url, token):
    """Uma vez por hora, envia a lista de vendedores do Automatiza (para o atendente escolher o nome na revisão)."""
    if os.path.exists(VENDEDORES_MARCA) and time.time() - os.path.getmtime(VENDEDORES_MARCA) < 3600:
        return
    cur = conn.cursor()
    cur.execute("select Id, Nome, Atividade, CodigoFilial from view_botvendas_vendedores")
    lista = [{"id": r[0], "nome": (r[1] or "").strip(), "atividade": r[2], "filial": r[3]} for r in cur.fetchall()]
    extras = [c for c in codigos_extras(cfg) if c not in {v["id"] for v in lista}]
    if extras:
        cur.execute("select f.Codigo, f.funcNome_, a.ativDescricao_, f.funcCodigo_Filial_Trabalho from funcionario f "
                    "left join atividade a on a.auxCodigo = f.Codigo_Atividade "
                    "where f.Situacao = 'ATIVO' and f.Codigo in (" + ",".join(["%s"] * len(extras)) + ")", extras)
        lista += [{"id": r[0], "nome": (r[1] or "").strip(), "atividade": r[2], "filial": r[3]} for r in cur.fetchall()]
    if lista:
        enviar(url, token, {"vendedores": lista})
        open(VENDEDORES_MARCA, "w").write(str(time.time()))
        log(f"{len(lista)} vendedores atualizados")


VITAMINAS_MARCA = os.path.join(AQUI, "vitaminas_ultima.txt")


def atualizar_vitaminas(conn, url, token):
    """Uma vez por dia, envia quanto vendeu cada vitamina Good Vit e Explend nos últimos 180 dias (ordem das ofertas no atendimento)."""
    hoje = f"{datetime.now():%Y-%m-%d}"
    if os.path.exists(VITAMINAS_MARCA) and open(VITAMINAS_MARCA).read().strip() == hoje:
        return
    open(VITAMINAS_MARCA, "w").write(hoje)  # marca antes: se falhar, só tenta de novo amanhã e não pesa o servidor a cada minuto
    cur = conn.cursor()
    cur.execute("select Codigo from mercadoria where (mercMercadoria like 'GOOD VIT%%' or mercMercadoria like '%%EXPLEND%%') and Situacao = %s", ["ATIVO"])
    codigos = [str(r[0]) for r in cur.fetchall()]  # texto: é como a tabela de itens guarda, e assim usa o índice
    if not codigos:
        return
    cur.execute("select i.Codigo_Mercadoria, sum(i.itvmQuantidade) from itens_venda_mercadoria i "
                "join venda v on v.Codigo = i.Codigo_Venda and v.filiCodigo = i.filiCodigo_Venda "
                "where i.Codigo_Mercadoria in (" + ",".join(["%s"] * len(codigos)) + ") and v.Situacao = 'ATIVO' "
                "and v.vendData_Server >= now() - interval 180 day group by i.Codigo_Mercadoria", codigos)
    vendidos = {str(r[0]).strip(): int(r[1] or 0) for r in cur.fetchall()}
    if vendidos:
        enviar(url, token, {"vendidos_vitaminas": vendidos})
        log(f"vitaminas: vendas de {len(vendidos)} produto(s) atualizadas")


def evento_do_pedido(situacao, ultimo_evento, notas):
    """O que aconteceu com o pedido no Automatiza: cancelado, faturado (cupom finalizado no caixa), entregue, ou nada ainda."""
    if situacao == "CANCELADO" or ultimo_evento == "pedido_cancelado":
        return "cancelado"
    if ultimo_evento == "pedido_entregue":
        return "entregue"
    if ultimo_evento == "pedido_faturado" or situacao == "CONCLUIDO" or (notas or 0) > 0:
        return "faturado"
    return None


TRANSF_FIM = ("faturada", "cancelada")


def soma_itens(cur, sql, partes, produto):
    """Soma a quantidade do produto em todas as partes do pedido (uma por loja)."""
    total = Decimal(0)
    for pt in partes:
        cur.execute(sql, [int(pt["codigo"]), int(pt["filial"]), produto])
        total += Decimal(str(cur.fetchone()[0] or 0))
    return total


def situacao_transferencia(cur, partes, eventos, t):
    """Em que pé está um item que era de outra loja. Só afirma "faturada" quando vê o item no cupom ligado ao pedido;
    venda lançada à parte não tem ligação com o pedido, então nesse caso quem confirma é o atendente, na tela."""
    produto, origem, destino = int(t["codigo"]), int(t["filial_origem"]), int(t["filial_destino"])
    pedido = soma_itens(cur, "select coalesce(sum(itpeQuantidade), 0) from itens_pedido_ecommerce where Codigo_Pedido_Ecommerce = %s "
                             "and filiCodigo_Pedido_Ecommerce = %s and Codigo_Mercadoria = %s", partes, produto)
    cupom = soma_itens(cur, "select coalesce(sum(i.itnoQtde), 0) from nota n join itens_nota i on i.Codigo_Nota = n.Codigo and i.filiCodigo_Nota = n.filiCodigo "
                            "where n.Codigo_Pedido_Ecommerce = %s and n.filiCodigo_Pedido_Ecommerce = %s and n.Situacao = 'ATIVO' and i.Codigo_Mercadoria = %s", partes, produto)
    por_filial = {int(pt["filial"]): e for pt, e in zip(partes, eventos)}
    if (pedido > 0 and cupom >= pedido) or por_filial.get(origem) in ("faturado", "entregue"):
        return "faturada"
    if destino != origem and por_filial.get(destino) in ("faturado", "entregue"):
        return "sem_cupom"
    cur.execute("select coalesce(sum(esfiEstoque), 0) from estoque_filiais where filiCodigo_Destino = %s and Codigo_Mercadoria = %s", [destino, produto])
    if Decimal(str(cur.fetchone()[0] or 0)) >= Decimal(str(t["quantidade"])):
        return "recebida"
    cur.execute("select count(*) from movimento_estoque where filiCodigo_Destino = %s and Codigo_Mercadoria = %s and moesData >= %s "
                "and moesOperacao = 'ENTRADA' and moesHistorico like 'ENTRADA POR TRAN%%'", [destino, produto, t["desde"]])
    return "recebida" if cur.fetchone()[0] else t["status"]


def conferir_transferencias(cur, url, token, pedido_id, partes, eventos, transf):
    """Atualiza o aviso de transferência e dá por resolvida a parte da outra loja quando todos os itens dela já têm desfecho."""
    mudou = []
    for t in transf:
        if t["status"] not in TRANSF_FIM:
            novo = situacao_transferencia(cur, partes, eventos, t)
            if novo != t["status"]:
                t["status"] = novo
                mudou.append({"id": t["id"], "status": novo})
    if mudou:
        enviar(url, token, {"transferencia_andamento": mudou})
        log(f"pedido {pedido_id}: transferência " + ", ".join(f"{m['id']} {m['status']}" for m in mudou))
    saida = []
    for pt, e in zip(partes, eventos):
        meus = [t for t in transf if int(t["filial_origem"]) == int(pt["filial"])]
        saida.append("faturado" if e in (None, "cancelado") and meus and all(t["status"] in TRANSF_FIM for t in meus) else e)
    return saida


def acompanhar(conn, url, token, filial, canal):
    """Só lê o Automatiza: vê se os pedidos já gravados foram faturados (cupom finalizado) ou cancelados e avisa o Supabase.
    Pedido repartido por loja: só é faturado/entregue quando TODAS as partes estiverem; só é cancelado quando todas forem canceladas."""
    itens = enviar(url, token, {"acompanhar": True}).get("itens", [])
    cur = conn.cursor()
    for i in itens:
        partes = i.get("partes") or ([{"filial": filial, "codigo": i["automatiza_codigo"]}] if i.get("automatiza_codigo") is not None else [])
        eventos = []
        for pt in partes:
            cur.execute("select p.Situacao, p.peecUltimo_Evento, "
                        "(select count(*) from nota n where n.Codigo_Pedido_Ecommerce = p.Codigo and n.filiCodigo_Pedido_Ecommerce = p.filiCodigo) "
                        "from pedido_ecommerce p where p.filiCodigo = %s and p.peecCanal = %s and p.Codigo = %s", [int(pt["filial"]), canal, int(pt["codigo"])])
            r = cur.fetchone()
            eventos.append(evento_do_pedido(*r) if r else "ausente")
        if not eventos or "ausente" in eventos:
            continue
        if i.get("transferencias") and not all(e == "cancelado" for e in eventos):
            try:
                eventos = conferir_transferencias(cur, url, token, i["id"], partes, eventos, i["transferencias"])
            except Exception as e:  # o aviso é secundário: nunca atrapalha os outros pedidos
                log(f"pedido {i['id']}: transferência: {e}")
        if all(e == "cancelado" for e in eventos):
            evento = "cancelado"
        elif any(e is None or e == "cancelado" for e in eventos):
            continue  # ainda falta alguma parte (ou uma parte foi cancelada e outra segue): não decide
        elif all(e == "entregue" for e in eventos):
            evento = "entregue"
        else:
            evento = "faturado"
        enviar(url, token, {"pedido_andamento": {"id": i["id"], "evento": evento}})
        log(f"pedido {i['id']} (Automatiza {i.get('automatiza_codigo')}, {len(partes)} parte(s)): {evento}")


def main():
    cfg = configparser.ConfigParser()
    if not cfg.read(os.path.join(AQUI, "config_pedidos.ini"), encoding="utf-8"):
        log("config_pedidos.ini não encontrado (copie config_pedidos.ini.exemplo e preencha)")
        return 2
    if "--conferir" in sys.argv:
        return conferir(cfg)
    url = cfg["supabase"]["url"].rstrip("/") + "/functions/v1/wa-sync-produtos"
    token = cfg["supabase"]["sync_token"]
    filial = int(cfg.get("pedidos", "filial", fallback="1"))
    canal = cfg.get("pedidos", "canal", fallback="BOTFARMANUTRI")
    parceiro = cfg.getint("pedidos", "parceiro_codigo", fallback=15)  # código em parceiro_ecommerce (define NFC-e/NF-e)

    reenviar_pendentes(url, token)
    conn = conectar(cfg)
    try:
        try:
            atualizar_vendedores(cfg, conn, url, token)
        except Exception as e:
            log(f"vendedores: {e}")
        pedidos = enviar(url, token, {"pedidos": True}).get("itens", [])
        for p in pedidos:
            try:
                codigo, cliente, partes, transferencias = gravar(conn, p, filial, canal, parceiro)
                conn.commit()
            except Exception as e:
                conn.rollback()
                log(f"pedido {p['id']}: ERRO {e}")
                informar(url, token, {"id": p["id"], "ok": False, "erro": str(e)[:400]})
                continue
            log(f"pedido {p['id']} gravado no Automatiza: código {codigo}, cliente {cliente}" + (f", partes {partes}" if len(partes) > 1 else ""))
            informar(url, token, {"id": p["id"], "ok": True, "codigo": codigo, "cliente": cliente, "partes": partes if len(partes) > 1 else None})
            for t in transferencias:
                try:
                    enviar(url, token, {"transferencia_necessaria": {"pedido_id": p["id"], **t}})
                    log(f"pedido {p['id']}: avisada transferência da filial {t['filial_origem']} para {t['filial_destino']}")
                except Exception as e:
                    log(f"pedido {p['id']}: não consegui avisar transferência da filial {t['filial_origem']}: {e}")
        try:
            acompanhar(conn, url, token, filial, canal)
        except Exception as e:
            log(f"acompanhamento: {e}")
        try:
            import entregas  # aqui dentro: um problema nas entregas nunca para os pedidos
            entregas.sincronizar(cfg, conn, lambda corpo: enviar(url, token, corpo), log)
        except Exception as e:
            log(f"entregas: {e}")
        try:
            atualizar_vitaminas(conn, url, token)
        except Exception as e:
            log(f"vitaminas: {e}")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        log(f"ERRO: {e}")
        sys.exit(1)
