# Atendimento próprio no WhatsApp (API oficial da Meta)

Base do bot/central de atendimento da Farmanutri, nos moldes do BotVendas. Passo 1: receber e guardar mensagens.

## O que existe
- **Tabelas** (`migrations/20261203_whatsapp_base.sql`): `wa_contatos`, `wa_conversas`, `wa_mensagens`. Só usuários logados leem; a escrita é feita pelas funções.
- **`wa-webhook`**: recebe as mensagens e os status de entrega da Meta, confere a assinatura (HMAC) e grava no banco.
- **`wa-send`**: envia texto ao cliente. Só aceita chamadas de vendedor logado.

## Segredos (Edge Functions > Secrets)
- `WA_VERIFY_TOKEN`: senha inventada, a mesma digitada na tela de webhook da Meta.
- `WA_APP_SECRET`: chave secreta do app (Meta for Developers > Configurações do app > Básico).
- `WA_TOKEN`: token de acesso da Meta. O temporário vale 24 horas; para uso contínuo, gerar o permanente (usuário do sistema).

## Endereço do webhook (colar na Meta)
`https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-webhook`, com o campo `messages` assinado.

## Teste atual
App Meta "Farmanutri Atendimento", número de teste da Meta (+1 555 161 2626), um celular cadastrado como destinatário.
