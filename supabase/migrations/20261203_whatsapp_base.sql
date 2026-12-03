-- Base do atendimento próprio no WhatsApp (API oficial da Meta). Passo 1: receber e guardar mensagens.
create table if not exists wa_contatos (
  id uuid primary key default gen_random_uuid(),
  telefone text not null unique,          -- só dígitos, com DDI (ex.: 5538988252724)
  nome text,
  criado_em timestamptz not null default now()
);

create table if not exists wa_conversas (
  id uuid primary key default gen_random_uuid(),
  contato_id uuid not null references wa_contatos(id) on delete cascade,
  numero_id text not null,                -- phone_number_id da Meta (permite usar 2+ números depois)
  status text not null default 'bot' check (status in ('bot','fila','atendendo','fechada')),
  vendedor_id uuid,                       -- auth.users do vendedor, quando estiver atendendo
  ultima_msg_em timestamptz not null default now(),
  ultima_msg_cliente_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists wa_conversas_status_idx on wa_conversas(status, ultima_msg_em desc);
create unique index if not exists wa_conversas_aberta_idx on wa_conversas(contato_id, numero_id) where status <> 'fechada';

create table if not exists wa_mensagens (
  id uuid primary key default gen_random_uuid(),
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  wa_id text unique,                      -- id da mensagem na Meta (evita duplicar quando a Meta reenvia)
  direcao text not null check (direcao in ('entrada','saida')),
  origem text not null default 'cliente' check (origem in ('cliente','bot','vendedor')),
  tipo text not null default 'text',
  texto text,
  midia_id text,
  status_envio text,                      -- sent, delivered, read, failed
  criado_em timestamptz not null default now()
);
create index if not exists wa_mensagens_conversa_idx on wa_mensagens(conversa_id, criado_em);

-- Só usuários logados leem; escrita só pelas Edge Functions (service role ignora o RLS).
alter table wa_contatos enable row level security;
alter table wa_conversas enable row level security;
alter table wa_mensagens enable row level security;
create policy wa_contatos_leitura on wa_contatos for select to authenticated using (true);
create policy wa_conversas_leitura on wa_conversas for select to authenticated using (true);
create policy wa_mensagens_leitura on wa_mensagens for select to authenticated using (true);
