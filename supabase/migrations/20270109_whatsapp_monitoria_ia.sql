-- Monitoria de atendimento via IA (#4): conversas em que um atendente (pessoa) participou e já terminaram são
-- avaliadas pela IA (nota 1 a 10) com base em critérios que o gerente escreve. A rotina (wa-rotinas) roda aos
-- poucos. Começa desligada: o gerente liga em Configurações → 🤖 Monitoria IA.
create table if not exists wa_avaliacoes_ia (
  id bigserial primary key,
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  vendedor_id uuid,
  nota int not null check (nota between 1 and 10),
  comentario text,
  criado_em timestamptz not null default now(),
  unique (conversa_id)
);
alter table wa_avaliacoes_ia enable row level security;
drop policy if exists wa_avaliacoes_ia_sel on wa_avaliacoes_ia;
create policy wa_avaliacoes_ia_sel on wa_avaliacoes_ia for select to authenticated using (true);
-- sem policy de escrita: só a rotina (service role) grava.

insert into wa_config (chave, valor) values
  ('monitoria_ia_ativa', 'nao'),
  ('monitoria_ia_criterios', 'Educação e simpatia; clareza das respostas; rapidez; confirmou entrega/retirada, endereço e forma de pagamento antes de fechar; não prometeu prazo ou desconto que não pode cumprir.')
on conflict (chave) do nothing;
