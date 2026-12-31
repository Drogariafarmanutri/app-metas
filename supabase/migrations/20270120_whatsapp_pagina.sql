-- Atendimento pela página da Farmanutri ("chatweb"): o cliente que está na fila recebe, no WhatsApp, um convite OPCIONAL para
-- continuar a conversa numa página do site. Quem não abre segue no WhatsApp normalmente. Nasce DESLIGADO.
alter table wa_conversas add column if not exists canal text not null default 'whatsapp'; -- 'pagina' = o cliente está com a página aberta agora

create table if not exists wa_pagina_sessoes (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,             -- só o hash do link; o link em si não fica guardado
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  numero_id text not null,                     -- número da farmácia (phone_number_id)
  para text not null,                          -- telefone do cliente, no formato em que a Meta recebe
  convidada_em timestamptz not null default now(),
  desde timestamptz not null default now(),    -- a página mostra só as mensagens a partir daqui
  expira_em timestamptz not null,
  aberta_em timestamptz,                       -- 1ª vez que o cliente abriu
  visto_em timestamptz,                        -- último sinal da página visível (nulo = fechou ou saiu dela)
  primeira_msg_em timestamptz,
  no_whatsapp boolean not null default false,  -- voltou para o WhatsApp
  voltou_em timestamptz
);
create index if not exists wa_pagina_sessoes_para_idx on wa_pagina_sessoes (para, numero_id, convidada_em desc);
create index if not exists wa_pagina_sessoes_conversa_idx on wa_pagina_sessoes (conversa_id);

-- Mensagens entregues pela página. As que o cliente não chegou a ver são reenviadas pelo WhatsApp (rotina de cada minuto).
create table if not exists wa_pagina_envios (
  id uuid primary key default gen_random_uuid(),
  sessao_id uuid not null references wa_pagina_sessoes(id) on delete cascade,
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  numero_id text not null,
  corpo jsonb not null,                        -- a mensagem como iria para a Meta (texto, foto, botões)
  criado_em timestamptz not null default now(),
  lida_em timestamptz,
  reenviada_em timestamptz
);
create index if not exists wa_pagina_envios_pendentes_idx on wa_pagina_envios (criado_em) where lida_em is null and reenviada_em is null;
create index if not exists wa_pagina_envios_conversa_idx on wa_pagina_envios (conversa_id);

-- Só as funções do servidor leem e gravam: nenhum acesso direto pelo navegador (nem do vendedor, nem do cliente).
alter table wa_pagina_sessoes enable row level security;
alter table wa_pagina_envios enable row level security;
revoke all on wa_pagina_sessoes, wa_pagina_envios from anon, authenticated;

insert into wa_config (chave, valor) values
  ('pagina_ativa', 'nao'), ('pagina_numeros', ''), ('pagina_percentual', '10'), ('pagina_testadores', '')
on conflict (chave) do nothing;

-- Números para o gerente acompanhar em Configurações.
create or replace function wa_pagina_resumo(p_dias int default 7) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_desde timestamptz := now() - make_interval(days => least(greatest(coalesce(p_dias, 7), 1), 90));
begin
  if not wa_eh_gerente() then return null; end if;
  return (select jsonb_build_object(
    'convites', count(*), 'abriram', count(aberta_em), 'escreveram', count(primeira_msg_em), 'voltaram', count(*) filter (where aberta_em is not null and voltou_em is not null),
    'agora', count(*) filter (where visto_em > now() - interval '70 seconds' and not no_whatsapp),
    'mensagens', (select count(*) from wa_pagina_envios e where e.criado_em >= v_desde and e.reenviada_em is null and e.lida_em is not null))
    from wa_pagina_sessoes where convidada_em >= v_desde);
end $$;
revoke all on function wa_pagina_resumo(int) from public, anon;
grant execute on function wa_pagina_resumo(int) to authenticated;
