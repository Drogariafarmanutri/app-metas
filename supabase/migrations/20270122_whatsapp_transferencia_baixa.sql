-- Aviso de transferência de estoque passa a ter fim. Situações (coluna status):
--   pendente (falta transferir) -> recebida (já está na loja que vende; falta pôr no cupom) -> faturada | cancelada (não vai mais)
--   sem_cupom: o cupom do pedido saiu sem o item (alguém precisa lançar a venda dele).
alter table wa_transferencias_estoque add column if not exists resolvido_por uuid;  -- quem tocou em "Já está no cupom" / "Não vai mais" (vazio = o robô)

-- Correção de segurança: esta tabela tinha ficado sem proteção por linha (dava para ler e alterar sem login).
alter table wa_transferencias_estoque enable row level security;
revoke all on wa_transferencias_estoque from anon;
revoke insert, update, delete, truncate on wa_transferencias_estoque from authenticated;
grant select on wa_transferencias_estoque to authenticated;
grant all on wa_transferencias_estoque to service_role;
drop policy if exists wa_transferencias_estoque_leitura on wa_transferencias_estoque;
create policy wa_transferencias_estoque_leitura on wa_transferencias_estoque for select to authenticated using (not (select wa_so_entregador()));
