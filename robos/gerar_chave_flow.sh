#!/usr/bin/env bash
# Gera o par de chaves do WhatsApp Flow (endereço com busca de bairro/CEP). Rode isso no SV-MATRIZ ou no seu
# computador (não peça pra ninguém gerar essa chave por você: a privada não deve sair da sua máquina).
#
# Depois de rodar:
#   1. flow_public.pem  -> registre na Meta (comando curl está no final deste script, só completar os dados).
#   2. flow_private.pem -> cole o CONTEÚDO inteiro (com as linhas -----BEGIN/END-----) no segredo
#      FLOW_PRIVATE_KEY das Edge Functions, no painel da Supabase. Depois apague o arquivo daqui.
set -e
openssl genrsa -out flow_private.pem 2048
openssl rsa -in flow_private.pem -pubout -out flow_public.pem
echo
echo "Pronto. flow_public.pem (manda pra Meta):"
cat flow_public.pem
echo
echo "Pra registrar na Meta (preencha PHONE_NUMBER_ID e TOKEN com os valores da conta WhatsApp Business):"
echo 'curl -X POST "https://graph.facebook.com/v21.0/PHONE_NUMBER_ID/whatsapp_business_encryption" \'
echo '  -H "Authorization: Bearer TOKEN" \'
echo '  --data-urlencode "business_public_key=$(cat flow_public.pem)"'
