// Temas sazonais do BOTFARMANUTRI — só visual (cores de fundo/cabeçalho + um emoji no título),
// não muda nada do funcionamento. Pensado pra crescer sozinho: pra adicionar uma data comemorativa
// nova, basta acrescentar um item em janelasDoAno() aqui (e o CSS correspondente, com
// html[data-tema="chave"] { ... }, em cada tela que usa este arquivo) — o resto (quando entra e
// quando sai) é calculado sozinho, ano após ano, sem precisar mexer de novo depois.
//
// As cores do tema "natal" foram tiradas direto do natal.css do site (drogariafarmanutri.com.br),
// pra bater com o que o cliente já está vendo lá.
(function () {
  function pascoaDomingo(ano) {
    // Algoritmo de Gauss/Meeus pra achar o domingo de Páscoa. Com isso, Carnaval e Páscoa (que
    // mudam de data todo ano) também ficam automáticos, sem precisar atualizar ano a ano.
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7,
      m = Math.floor((a + 11 * h + 22 * l) / 451), mes = Math.floor((h + l - 7 * m + 114) / 31),
      dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(ano, mes - 1, dia);
  }
  function addDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function domingoDoMes(ano, mes, ordem) {
    // ordem 1 = primeiro domingo do mês, 2 = segundo domingo, etc. (mes: 1-12)
    const d = new Date(ano, mes - 1, 1);
    let achados = 0;
    while (true) { if (d.getDay() === 0) { achados++; if (achados === ordem) return new Date(d); } d.setDate(d.getDate() + 1); }
  }
  function ultimaSextaDoMes(ano, mes) {
    const d = new Date(ano, mes, 0); // mes é 1-based aqui (new Date(ano, mes, 0) = último dia do mês "mes")
    while (d.getDay() !== 5) d.setDate(d.getDate() - 1);
    return d;
  }
  function ymd(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

  // Datas comemorativas de varejo/farmácia já pensadas pra frente. Pra adicionar uma nova, só
  // acrescentar um objeto {tema, de, ate} aqui — não precisa mexer em mais nada deste arquivo.
  function janelasDoAno(ano) {
    const pascoa = pascoaDomingo(ano), carnaval = addDias(pascoa, -47), bf = ultimaSextaDoMes(ano, 11);
    return [
      { tema: "ano-novo", de: new Date(ano, 0, 1), ate: new Date(ano, 0, 6) },
      { tema: "carnaval", de: addDias(carnaval, -2), ate: addDias(carnaval, 1) },
      { tema: "pascoa", de: addDias(pascoa, -6), ate: pascoa },
      { tema: "namorados", de: new Date(ano, 5, 8), ate: new Date(ano, 5, 12) },
      { tema: "maes", de: addDias(domingoDoMes(ano, 5, 2), -6), ate: domingoDoMes(ano, 5, 2) },
      { tema: "pais", de: addDias(domingoDoMes(ano, 8, 2), -6), ate: domingoDoMes(ano, 8, 2) },
      { tema: "black-friday", de: addDias(bf, -6), ate: bf },
      { tema: "natal", de: new Date(ano, 10, 25), ate: new Date(ano, 11, 31) },
    ];
  }

  // Nome curto e emoji de cada tema, pra mostrar no título da tela. Acrescente aqui também ao
  // criar um tema novo em janelasDoAno().
  const INFO = {
    "ano-novo": { emoji: "🎆", nome: "Ano Novo" },
    carnaval: { emoji: "🎭", nome: "Carnaval" },
    pascoa: { emoji: "🐣", nome: "Páscoa" },
    namorados: { emoji: "💝", nome: "Dia dos Namorados" },
    maes: { emoji: "🌷", nome: "Dia das Mães" },
    pais: { emoji: "👔", nome: "Dia dos Pais" },
    "black-friday": { emoji: "🏷️", nome: "Black Friday" },
    natal: { emoji: "🎄", nome: "Natal" },
  };

  function temaDoDia(hoje) {
    hoje = hoje || new Date();
    const chave = ymd(hoje);
    for (const j of janelasDoAno(hoje.getFullYear())) {
      if (chave >= ymd(j.de) && chave <= ymd(j.ate)) return j.tema;
    }
    return "";
  }

  window.BOTFARMANUTRI_TEMAS = { temaDoDia, info: INFO };
  // Aplica sozinho assim que o arquivo carrega — cada tela só precisa importar este script.
  const t = temaDoDia();
  if (t) document.documentElement.dataset.tema = t;
})();
