// Configuração do App de Metas Farmanutri (projeto Supabase "farmanutri-metas").
// A chave "anon public" pode ficar aqui: ela só dá acesso ao que as regras
// de segurança do banco permitem (cada vendedor vê só os próprios números).
// NUNCA coloque aqui a chave "service_role" / "sb_secret".
window.APP_CONFIG = {
  SUPABASE_URL: "https://pfhkysaprroqgfbzrgsr.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA",
  // Chave do Google Maps Platform (projeto "My Maps Project"), restrita aos domínios
  // da Farmanutri e às APIs de Places/Maps. Usada na tela de atendimento para
  // buscar o endereço quando o cliente não manda pronto (lupa ao lado da Rua).
  GOOGLE_MAPS_API_KEY: "AIzaSyB264OSkwqwDmp-koP73P2TcmcXyBrp5Ic",
};
