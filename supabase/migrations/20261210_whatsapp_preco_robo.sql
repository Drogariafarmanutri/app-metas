-- Robô de preços: nova etapa "preco" da conversa, novo texto do menu (opção 1) e textos da consulta.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'wa_conversas'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%etapa%'
  loop
    execute format('alter table wa_conversas drop constraint %I', c.conname);
  end loop;
end $$;
alter table wa_conversas add constraint wa_conversas_etapa_check check (etapa in ('novo','menu','preco','encaminhada'));

insert into wa_textos (chave, texto) values
 ('menu', $t$Digite o número da opção:
1️⃣ Consultar preço com Robô (você digita o nome do produto)
2️⃣ Entrega: prazo e taxa
3️⃣ Horário e lojas
4️⃣ Exames e serviços
5️⃣ Falar com um atendente$t$),
 ('preco_pergunta', $t$Qual produto você procura? 🔎
Digite o *nome* (ex.: dipirona 1g) ou o *código de barras*.

Para voltar ao início digite *menu*; para falar com uma pessoa, *atendente*.$t$),
 ('preco_nao_achou', $t$Não encontrei esse produto. 😕 Confira o nome ou digite o código de barras.

Para falar com uma pessoa digite *atendente*; para voltar ao início, *menu*.$t$),
 ('preco_rodape', $t$Para ver a *foto*, digite o nome completo do produto. Para *comprar*, digite *atendente*. Quer consultar outro produto? É só digitar o nome. Digite *menu* para voltar ao início. 💚$t$),
 ('preco_rodape_unico', $t$Para *comprar*, digite *atendente*. Quer consultar outro produto? É só digitar o nome. Digite *menu* para voltar ao início. 💚$t$),
 ('preco_erro', $t$Não consegui consultar agora. Digite *atendente* para falar com uma pessoa.$t$)
on conflict (chave) do update set texto = excluded.texto, atualizado_em = now();
