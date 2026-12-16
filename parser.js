// Entende frases como "gastei 35 reais no almoço" sem usar IA.
// Devolve { valor, categoria, descricao, data } ou { erro }.
(function (root) {
  var CATEGORIAS = [
    { nome: 'Alimentação', palavras: ['almoco', 'almocar', 'jantar', 'janta', 'cafe', 'lanche', 'restaurante', 'ifood', 'padaria', 'pizza', 'hamburguer', 'comida', 'sorvete', 'acai', 'pastel', 'marmita', 'delivery', 'refeicao', 'doce', 'salgado', 'bala', 'chiclete', 'pao', 'bolo', 'cafezinho', 'restaurant'] },
    { nome: 'Mercado', palavras: ['mercado', 'supermercado', 'feira', 'acougue', 'hortifruti', 'sacolao', 'atacadao', 'compras do mes'] },
    { nome: 'Transporte', palavras: ['uber', '99', 'taxi', 'onibus', 'metro', 'trem', 'gasolina', 'combustivel', 'etanol', 'alcool', 'estacionamento', 'pedagio', 'passagem', 'bilhete', 'posto', 'mecanico', 'oficina', 'carro', 'moto', 'bicicleta', 'patinete'] },
    { nome: 'Casa', palavras: ['aluguel', 'luz', 'energia', 'agua', 'internet', 'condominio', 'gas', 'celular', 'telefone', 'faxina', 'diarista', 'iptu', 'reforma', 'moveis', 'movel'] },
    { nome: 'Saúde', palavras: ['farmacia', 'remedio', 'medico', 'consulta', 'dentista', 'exame', 'hospital', 'plano de saude', 'terapia', 'psicologo', 'academia', 'vitamina'] },
    { nome: 'Lazer', palavras: ['cinema', 'show', 'bar', 'cerveja', 'chopp', 'festa', 'balada', 'viagem', 'hotel', 'netflix', 'spotify', 'streaming', 'jogo', 'ingresso', 'teatro', 'passeio', 'praia'] },
    { nome: 'Compras', palavras: ['roupa', 'camisa', 'camiseta', 'calca', 'sapato', 'tenis', 'presente', 'loja', 'amazon', 'shopee', 'mercado livre', 'shein', 'perfume', 'maquiagem', 'eletronico', 'fone'] },
    { nome: 'Educação', palavras: ['curso', 'livro', 'escola', 'faculdade', 'mensalidade', 'apostila', 'aula'] },
    { nome: 'Cuidados pessoais', palavras: ['cabelo', 'cabeleireiro', 'barbeiro', 'barbearia', 'manicure', 'salao', 'unha'] }
  ];
  var OUTROS = 'Outros';

  var UNIDADES = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700, oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900 };

  function semAcento(t) {
    return t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  // "trinta e cinco" -> 35, "mil e duzentos" -> 1200
  function palavrasParaNumero(tokens) {
    var total = 0, atual = 0, achou = false;
    for (var i = 0; i < tokens.length; i++) {
      var w = tokens[i];
      if (w === 'e' && achou) continue;
      if (w === 'mil') { total += (atual || 1) * 1000; atual = 0; achou = true; continue; }
      if (UNIDADES.hasOwnProperty(w)) { atual += UNIDADES[w]; achou = true; continue; }
      break;
    }
    return achou ? total + atual : null;
  }

  // Troca números por extenso por algarismos: "trinta e cinco reais" -> "35 reais"
  function trocarExtenso(texto) {
    var tokens = texto.split(/\s+/);
    var saida = [];
    var crus = tokens;
    tokens = tokens.map(semAcento);
    for (var i = 0; i < tokens.length; i++) {
      var w = tokens[i];
      if (UNIDADES.hasOwnProperty(w) || w === 'mil') {
        // "um"/"uma" sozinhos geralmente são artigo ("um café"), exceto antes de "real"/"reais"/"mil"
        var j = i, seq = [];
        while (j < tokens.length && (UNIDADES.hasOwnProperty(tokens[j]) || tokens[j] === 'mil' || (tokens[j] === 'e' && j + 1 < tokens.length && (UNIDADES.hasOwnProperty(tokens[j + 1]) || tokens[j + 1] === 'mil')))) {
          seq.push(tokens[j]); j++;
        }
        var prox = tokens[j] || '';
        var soArtigo = seq.length === 1 && (w === 'um' || w === 'uma') && !/^(real|reais|conto|contos|pila|centavo|centavos)$/.test(prox);
        if (!soArtigo) {
          // "cinquenta e oito e noventa" = 58 e 90: um número novo começa quando o valor sobe
          var grupos = [[]], ultimo = Infinity;
          seq.forEach(function (w2) {
            if (w2 === 'e') { grupos[grupos.length - 1].push(w2); return; }
            var val = w2 === 'mil' ? Infinity : UNIDADES[w2];
            if (w2 !== 'mil' && val >= ultimo && grupos[grupos.length - 1].length) {
              var g = grupos[grupos.length - 1];
              if (g[g.length - 1] === 'e') g.pop();
              grupos.push([]);
            }
            grupos[grupos.length - 1].push(w2);
            ultimo = w2 === 'mil' ? Infinity : val;
          });
          saida.push(grupos.map(palavrasParaNumero).join(' e '));
          i = j - 1;
          continue;
        }
      }
      saida.push(crus[i]);
    }
    return saida.join(' ');
  }

  function acharValor(t) {
    // "35 reais e 50 centavos" / "35 e 50"
    var m = t.match(/(\d+)\s*(?:reais|real|conto|contos|pila)?\s*e\s*(\d{1,2})\s*(?:centavos?)?\b/);
    if (m && (/reais|real|centavo|conto|pila/.test(m[0]) || m[2].length === 2)) {
      return { valor: parseInt(m[1], 10) + parseInt(m[2], 10) / 100, trecho: m[0] };
    }
    // "R$ 1.234,56" / "35,50" / "35.50" / "35"
    m = t.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*(?:reais|real|conto|contos|pila|r\$))?/);
    if (m) {
      var bruto = m[1];
      var n;
      if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(bruto)) n = parseFloat(bruto.replace(/\./g, '').replace(',', '.'));
      else n = parseFloat(bruto.replace(',', '.'));
      return { valor: n, trecho: m[0] };
    }
    var c = t.match(/(\d+)\s*centavos?/);
    if (c) return { valor: parseInt(c[1], 10) / 100, trecho: c[0] };
    return null;
  }

  function acharCategoria(t) {
    for (var i = 0; i < CATEGORIAS.length; i++) {
      var cat = CATEGORIAS[i];
      for (var k = 0; k < cat.palavras.length; k++) {
        var p = cat.palavras[k];
        var re = new RegExp('(^|[^a-z0-9])' + p.replace(/ /g, '\\s+') + 's?($|[^a-z0-9])');
        if (re.test(t)) return cat.nome;
      }
    }
    return OUTROS;
  }

  function acharData(t, agora) {
    var d = new Date(agora.getTime());
    if (/\banteontem\b/.test(t)) d.setDate(d.getDate() - 2);
    else if (/\bontem\b/.test(t)) d.setDate(d.getDate() - 1);
    return d;
  }

  function limparDescricao(lower, trechoValor) {
    // lower: frase em minúsculas, com acentos, números já em algarismos
    var idx = semAcento(lower).indexOf(trechoValor);
    var fonte = lower;
    if (idx >= 0) fonte = fonte.slice(0, idx) + ' ' + fonte.slice(idx + trechoValor.length);
    fonte = fonte
      .replace(/(^|\s)(eu\s+)?(gastei|paguei|comprei|gasto|gastou|foi|foram|deu|custou|torrei)(?=\s|$)/g, ' ')
      .replace(/(^|\s)(hoje|ontem|anteontem|agora)(?=\s|$)/g, ' ')
      .replace(/r\$/g, ' ')
      .replace(/(^|\s)(reais|real|contos?|pila|centavos?)(?=\s|$)/g, ' ')
      .replace(/[.!?,;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    var prep = /^(com|no|na|nos|nas|em|de|do|da|pelo|pela|pra|para|pro|um|uma|o|a|e)\s+/;
    for (var i = 0; i < 3; i++) fonte = fonte.replace(prep, '');
    fonte = fonte.replace(/\s+(no|na|em|de|do|da|e)$/, '').trim();
    if (!fonte) return '';
    return fonte.charAt(0).toUpperCase() + fonte.slice(1);
  }

  function parseGasto(frase, agora) {
    agora = agora || new Date();
    if (!frase || !frase.trim()) return { erro: 'vazio' };
    var lower = trocarExtenso(frase.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim());
    var t = semAcento(lower);
    var v = acharValor(t);
    if (!v || !(v.valor > 0)) return { erro: 'sem-valor' };
    var categoria = acharCategoria(t);
    var descricao = limparDescricao(lower, v.trecho) || categoria;
    return {
      valor: Math.round(v.valor * 100) / 100,
      categoria: categoria,
      descricao: descricao,
      data: acharData(t, agora).toISOString()
    };
  }

  var api = { parseGasto: parseGasto, CATEGORIAS: CATEGORIAS.map(function (c) { return c.nome; }).concat([OUTROS]) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Gastos = api;
})(this);
