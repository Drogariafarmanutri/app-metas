-- O cargo ENTREGADOR vem do Automatiza (funcionario.Codigo_Atividade = 1), gravado em vendedores.entregador pelo sincronizador.
-- Aqui o banco garante que ele só leia o que o painel de logística precisa: pedidos com entrega ainda pendente.
create or replace function wa_so_entregador() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from vendedores v where v.user_id = auth.uid() and v.entregador is true and v.gestor is not true)
$$;
revoke all on function wa_so_entregador() from public, anon;
grant execute on function wa_so_entregador() to authenticated;

-- A 20270117 liberava também os pedidos já entregues; agora só os pendentes (e só esses, mesmo com a conversa na fila).
drop policy if exists wa_pedidos_leitura on wa_pedidos;
create policy wa_pedidos_leitura on wa_pedidos for select to authenticated using (
  case when (select wa_so_entregador())
    then (select wa_eh_entregador()) and entrega = true and status = 'enviado' and (fase is null or fase = 'faturado')
    else wa_pode_ver_conversa(conversa_id) end
);

-- Políticas restritivas: somam-se às de leitura já existentes e fecham conversas e dados de clientes para o entregador.
do $$
declare t text;
begin
  foreach t in array array['wa_contatos','wa_conversas','wa_mensagens','wa_clientes'] loop
    execute format('drop policy if exists %I on %I', t || '_sem_entregador', t);
    execute format('create policy %I on %I as restrictive for select to authenticated using (not (select wa_so_entregador()))', t || '_sem_entregador', t);
  end loop;
end $$;
