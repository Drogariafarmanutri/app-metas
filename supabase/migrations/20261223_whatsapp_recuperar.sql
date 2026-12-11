-- Recuperar conversas perdidas: se o vendedor respondeu (ex.: mandou o orçamento) e o cliente sumiu, o robô manda UM lembrete.
-- Também há um alerta de conversas em que o cliente escreveu e ninguém respondeu (lista na configuração).
alter table wa_conversas add column if not exists recuperacao_em timestamptz;
insert into wa_config (chave, valor) values
  ('recuperacao_ativa', 'nao'), ('recuperacao_horas', '3'), ('recuperacao_alerta_min', '15')
on conflict (chave) do nothing;
