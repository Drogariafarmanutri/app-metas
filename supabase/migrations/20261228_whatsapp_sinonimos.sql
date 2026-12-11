-- Marca conhecida -> princípio ativo. Quando o cliente pede um nome que não existe no catálogo (ex.: "viagra"),
-- o robô procura o princípio ativo ("sildenafila") e mostra o genérico/similar. Editável pelo gerente na configuração.
create table if not exists wa_sinonimos (
  marca text primary key,           -- minúsculo, sem acento
  ativo text not null,              -- como aparece nos nomes do catálogo, minúsculo e sem acento
  criado_em timestamptz not null default now()
);
alter table wa_sinonimos enable row level security;
drop policy if exists wa_sinonimos_leitura on wa_sinonimos;
create policy wa_sinonimos_leitura on wa_sinonimos for select to authenticated using (true);
drop policy if exists wa_sinonimos_gerente on wa_sinonimos;
create policy wa_sinonimos_gerente on wa_sinonimos for all to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());

insert into wa_sinonimos (marca, ativo) values
  ('viagra','sildenafila'),('cialis','tadalafila'),('tylenol','paracetamol'),('novalgina','dipirona'),('anador','dipirona'),
  ('advil','ibuprofeno'),('alivium','ibuprofeno'),('cataflam','diclofenaco'),('voltaren','diclofenaco'),('aspirina','acido acetilsalicilico'),
  ('aas','acido acetilsalicilico'),('buscopan','escopolamina'),('luftal','simeticona'),('claritin','loratadina'),('zyrtec','cetirizina'),
  ('allegra','fexofenadina'),('polaramine','dexclorfeniramina'),('amoxil','amoxicilina'),('zitromax','azitromicina'),('cipro','ciprofloxacino'),
  ('keflex','cefalexina'),('losec','omeprazol'),('nexium','esomeprazol'),('pantozol','pantoprazol'),('motilium','domperidona'),
  ('plasil','metoclopramida'),('glifage','metformina'),('diovan','valsartana'),('cozaar','losartana'),('norvasc','anlodipino'),
  ('lipitor','atorvastatina'),('zocor','sinvastatina'),('flagyl','metronidazol'),('diflucan','fluconazol'),('nisulid','nimesulida'),
  ('olcadil','cloridrato de ciclobenzaprina'),('torsilax','ciclobenzaprina'),('dramin','dimenidrinato'),('targifor','arginina'),('benalet','benzocaina')
on conflict (marca) do nothing;
