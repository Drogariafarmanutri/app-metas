-- Grupo VIP de ofertas: depois do aviso de saída/retirada o cliente é convidado UMA vez por pedido. Quem aceita recebe o link e não é mais convidado.
alter table wa_contatos add column if not exists grupo_vip_entrou_em timestamptz;
alter table wa_contatos add column if not exists grupo_vip_recusas int not null default 0;
alter table wa_pedidos add column if not exists convidou_vip_em timestamptz;
insert into wa_config (chave, valor) values
  ('grupo_vip_ativo', 'sim'), ('grupo_vip_link', 'https://chat.whatsapp.com/KXDsP41jsBz37mPP8nvhTy'), ('grupo_vip_max_recusas', '3')
on conflict (chave) do nothing;
