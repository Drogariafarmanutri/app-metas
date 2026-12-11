-- Grafias que a transcrição do áudio costuma gerar -> nome como está no catálogo.
insert into wa_sinonimos (marca, ativo) values
  ('sorrisal','sonrisal'),('sonrrisal','sonrisal'),('lactopurga','lacto purga'),('lactopurgas','lacto purga')
on conflict (marca) do nothing;
