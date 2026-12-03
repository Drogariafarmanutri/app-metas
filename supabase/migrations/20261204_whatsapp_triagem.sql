-- Triagem do WhatsApp: etapa/setor da conversa, textos editáveis e respostas rápidas (copiadas do BotVendas).

alter table wa_conversas
  add column if not exists etapa text not null default 'novo' check (etapa in ('novo','menu','encaminhada')),
  add column if not exists setor text check (setor in ('televendas','iqnus'));

create table if not exists wa_textos (
  chave text primary key,
  texto text not null,
  atualizado_em timestamptz not null default now()
);

create table if not exists wa_respostas_rapidas (
  id bigint generated always as identity primary key,
  atalho text not null unique,
  texto text not null,
  setores text[] not null default '{}',   -- vazio = todos os setores
  criado_em timestamptz not null default now()
);

alter table wa_textos enable row level security;
alter table wa_respostas_rapidas enable row level security;
create policy wa_textos_select on wa_textos for select to authenticated using (true);
create policy wa_respostas_rapidas_select on wa_respostas_rapidas for select to authenticated using (true);

insert into wa_textos (chave, texto) values
 ('abre', '08:00'),
 ('fecha', '21:30'),
 ('saudacao', $t$Olá {nome}! 💚 Aqui é a Farmanutri. Como posso te ajudar hoje?$t$),
 ('menu', $t$Digite o número da opção:
1️⃣ Consultar produto ou preço
2️⃣ Entrega: prazo e taxa
3️⃣ Horário e lojas
4️⃣ Exames e serviços
5️⃣ Falar com um atendente$t$),
 ('prazo_entrega', $t$Nosso prazo de entrega é de 50 a 60 minutos, mas dependendo do fluxo pode chegar antes. 😊
A taxa depende do seu bairro e é reduzida no pagamento via PIX.

Para saber a taxa do seu endereço, digite 5 e um atendente te informa.$t$),
 ('lojas', $t$Atendemos todos os dias das {abre} às {fecha}.
Lojas: Matriz (Av. das Américas, João Alves), Maracanã, Independência (Interlagos) e São Geraldo.

Para outra dúvida, digite *menu*.$t$),
 ('transfere', $t$Estou te transferindo para a equipe responsável, que dará continuidade ao seu atendimento. 💚$t$),
 ('fora_horario', $t$No momento estamos fora do horário de atendimento ({abre} às {fecha}). Sua mensagem ficou registrada e respondemos assim que abrirmos. 💚$t$),
 ('invalida', $t$Não entendi essa opção. 😅 Digite um número de 1 a 5.$t$)
on conflict (chave) do nothing;

insert into wa_respostas_rapidas (atalho, texto, setores) values
 ('Inicio', $t$Olá {nome}! Estou à disposição para te ajudar. Em que posso te atender hoje?$t$, '{televendas,iqnus}'),
 ('algo mais', $t$Posso te ajudar em algo mais?$t$, '{televendas,iqnus}'),
 ('Endereço de entrega', $t$Qual seu endereço para entrega? Informe por favor também um ponto de referência para facilitar ao entregador.$t$, '{televendas,iqnus}'),
 ('Ponto de referência', $t$Informa, por favor, um ponto de referência por gentileza 😃$t$, '{televendas,iqnus}'),
 ('Prazo de entrega', $t$Nosso prazo de entrega é de 50 a 60 minutos, mas dependendo do fluxo poderá chegar antes. 😊$t$, '{televendas,iqnus}'),
 ('PAGAMENTO', $t$O pagamento é no PIX? A taxa de entrega é reduzida nesta forma de pagamento. Se for no dinheiro me informe para quanto é o troco por gentileza.$t$, '{}'),
 ('PIX', $t$Nossa chave PIX é o CNPJ: 10578913000143. No nome da FARMANUTRI COM. DE PRODUTOS FARMACEUTICOS. Assim que fizer o pagamento me envie o comprovante que já libero a entrega.$t$, '{}'),
 ('transfere setor', $t$Estou te transferindo para a equipe responsável e eles irão dar continuidade ao seu atendimento.$t$, '{televendas,iqnus}'),
 ('OFERECE FARMACINHA', $t$💚 Aproveitando seu pedido… Você já garantiu sua farmacinha básica? Temos itens essenciais que sempre salvam na hora do aperto: termômetro, vitamina C, analgésico, antialérgico, curativo e soro fisiológico. Quer que eu inclua algum desses pra você já deixar tudo completo em casa? 😉 É melhor ter e não precisar… do que precisar e não ter!$t$, '{}'),
 ('Oferece para mamãe', $t$💛 Mãe prevenida vale por duas! Já que você está finalizando seu pedido, quer aproveitar e deixar a farmacinha das crianças em dia? Temos termômetro, vitamina infantil, antitérmico, soro, curativos e antialérgico. Criança não avisa quando vai precisar, né? 😉 Quer que eu inclua algum item pra você já ficar tranquila?$t$, '{}'),
 ('OFERECER PRODUTO PRA IDOSO', $t$💙 Cuidado nunca é demais! Além do seu pedido, posso te sugerir alguns itens importantes para o dia a dia? Vitamina, monitor de pressão, glicose, pomada para dores musculares e soro fisiológico são sempre bons para ter em casa. Quer aproveitar e já deixar tudo completo?$t$, '{}'),
 ('OFERTAS', $t$🚨 SUPER OFERTA NA FARMANUTRI! 🚨 Aproveite nossas ofertas imperdíveis e economize de verdade! 💚💛 Não perca essa oportunidade de garantir os produtos que você precisa com preços especiais. Corra até uma de nossas lojas e aproveite, porque é por tempo limitado!$t$, '{}'),
 ('Puxa conversa', $t$Ei! 👋😄 Acho que seu WhatsApp entrou no modo ‘silencioso ninja’ 😂 Só voltei pra te dizer que tô por aqui e, ó… temos umas promoções quentinhas que podem te interessar!🔥🛒 Se quiser, mando tudo pra você agora!$t$, '{}'),
 ('Puxa conversa2', $t$Voltei! 😄 Achei que o WhatsApp tinha te sequestrado por uns minutos 😂 Tô por aqui e com promoções fresquinhas saindo do forno! Quer ver?$t$, '{}'),
 ('Puxa conversa3', $t$Oi! 👋 Seu chat ficou tão quietinho que achei que tinha entrado no modo ‘economia de energia’ 😂 Aproveita que temos promoções top rolando! Te mando?$t$, '{}'),
 ('Puxa conversa4', $t$Shhh… silêncio total aí 😅 Enquanto isso, adivinha? As promoções aqui estão fazendo barulho! 🔥 Quer receber?$t$, '{}'),
 ('Puxa conversa5', $t$Voltei! 😂 Achei que o WhatsApp tinha te deixado no modo silencioso… Mas aqui na Farmanutri o barulho é de promoção boa! 🛒✨ Te envio as ofertas?$t$, '{}'),
 ('Puxa conversa6', $t$Olha eu de novo! 😄 Seu chat ficou mudo, mas as promoções aqui tão gritandooo 😂🔥 Quer dar uma olhadinha?$t$, '{}')
on conflict (atalho) do nothing;
