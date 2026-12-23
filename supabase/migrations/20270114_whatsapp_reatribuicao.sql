-- Redirecionamento automático de conversa parada: se o atendente que assumiu demorar demais pra responder o
-- cliente, avisa ele (recado interno, 1 min antes do prazo) e, se não responder até o prazo, passa a conversa
-- pra outro atendente que estiver com o painel aberto (online) na hora. Config em wa_config:
-- reatribuicao_ativa ("sim"/"nao") e reatribuicao_minutos (padrão 10).

-- Presença: a tela de atendimento bate de tempos em tempos enquanto está aberta; "online" = visto_em recente.
alter table vendedores add column if not exists visto_em timestamptz;

-- Controla o aviso prévio e a última redireção automática, pra não repetir a cada minuto.
alter table wa_conversas add column if not exists aviso_demora_em timestamptz;
alter table wa_conversas add column if not exists reatribuida_em timestamptz;

insert into wa_config (chave, valor) values ('reatribuicao_ativa', 'nao') on conflict (chave) do nothing;
insert into wa_config (chave, valor) values ('reatribuicao_minutos', '10') on conflict (chave) do nothing;
