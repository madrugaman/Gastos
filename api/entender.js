// Recebe a frase falada e pede para a IA (Claude Haiku) entender o gasto.
// A chave da IA fica só aqui no servidor (variável ANTHROPIC_API_KEY na Vercel).
// Só quem tem conta usa a IA, com limite diário por pessoa (LIMITE_IA_DIA).
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { exigirConta } from './_comum.js';

export const MOEDAS = ['BRL', 'EUR', 'USD', 'GBP', 'CHF', 'ARS', 'CLP', 'UYU', 'MXN', 'CAD', 'AUD', 'JPY'];
export const CATEGORIAS = ['Alimentação', 'Mercado', 'Transporte', 'Casa', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Cuidados pessoais', 'Outros'];

const Resposta = z.object({
  acao: z.enum(['registrar', 'perguntar', 'nada', 'criar_evento', 'encerrar_evento', 'total_evento', 'consultar', 'definir_fixos', 'remover_fixo', 'definir_saldo', 'criar_objetivo', 'guardar_objetivo', 'remover_objetivo', 'ver_objetivo']),
  gastos: z.array(z.object({
    valor: z.number(),
    categoria: z.enum(CATEGORIAS),
    descricao: z.string(),
    data: z.string(),
    evento: z.string(),
    moeda: z.enum(MOEDAS),
  })),
  evento: z.string(),
  fixos: z.array(z.object({
    tipo: z.enum(['renda', 'gasto']),
    descricao: z.string(),
    valor: z.number(),
    categoria: z.enum(CATEGORIAS),
    dia: z.number().int(),
    ate: z.string(),
  })),
  saldo: z.number(),
  objetivo: z.object({
    nome: z.string(),
    valor: z.number(),
    prazo: z.string(),
    guardado: z.number(),
    estimativa: z.boolean(),
    detalhes: z.string(),
  }),
  consulta: z.object({
    titulo: z.string(),
    inicio: z.string(),
    fim: z.string(),
    categorias: z.array(z.enum(CATEGORIAS)),
    busca: z.string(),
    evento: z.string(),
    tipo: z.enum(['total', 'maiores', 'por_categoria', 'comparar', 'saldo_mes', 'projecao']),
    comparar_inicio: z.string(),
    comparar_fim: z.string(),
  }),
  resposta: z.string(),
});

function montarSistema(hoje, eventos, ativo, fixos, saldo, objetivos) {
  const fixosTxt = fixos.length ? fixos.map(f => '"' + f + '"').join(', ') : 'nenhum';
  return `Você é o assistente de um app brasileiro de anotar gastos por voz.
O texto do usuário vem do reconhecimento de voz do iPhone e pode ter erros, palavras repetidas ou números escritos por extenso.

Hoje é ${hoje} (ano-mês-dia).
Eventos que já existem (viagens, festas etc.): ${eventos.length ? eventos.map(e => '"' + e + '"').join(', ') : 'nenhum'}.
Saldo informado pela pessoa: ${saldo || 'nenhum'}.
Objetivos da pessoa: ${objetivos.length ? objetivos.map(o => '"' + o + '"').join(', ') : 'nenhum'}.
Evento ativo agora: ${ativo ? '"' + ativo + '"' : 'nenhum'}.

Para cada gasto, descubra:
- moeda: a moeda em que a pessoa falou o valor: BRL para reais (padrão quando não disser), EUR para euros, USD para dólares, e assim por diante (${MOEDAS.join(', ')}).
- valor: o número na moeda falada (com até 2 casas), sem converter. O app converte para reais pela cotação do dia.
  Como as pessoas falam valores com centavos (todos são UM valor só):
  "58 e 90" = 58.90; "25 e 63 euros" = 25.63 euros; "cinquenta e oito e noventa" = 58.90;
  "25 ponto 63", "25. 63", "25 vírgula 63", "25,63" = 25.63; "35 reais e 50 centavos" = 35.50; "uns 30" = 30; "dez conto" = 10.
  Um número seguido de "e" e de outro número de 1 ou 2 dígitos, sem um item diferente entre eles, é sempre UM valor com centavos.
  Só são DOIS gastos quando há dois itens diferentes ("20 no café e 15 no uber").
  A moeda dita no fim vale para o valor inteiro ("25 e 63 euros" é tudo em euros).
- categoria: uma de ${CATEGORIAS.join(', ')}.
- descricao: 1 a 4 palavras em português, com a primeira letra maiúscula (ex.: "Almoço", "Hotel em Berlim").
- data no formato AAAA-MM-DD. Sem data falada, use hoje. "ontem" = um dia antes. "dia 3" = o dia 3 mais recente que não esteja no futuro. Nunca use data futura.
- evento: o nome exato de um evento existente quando a pessoa disser que o gasto é dele ("na viagem", "no casamento"), ou o nome de um evento novo se ela citar um que ainda não existe. Se ela não falar de evento e houver evento ativo, use o evento ativo. Senão, "".
Uma frase pode ter vários gastos ("20 no café e 15 no uber").

Escolha a acao:
- "registrar": quando todo gasto tem valor. Se a categoria não estiver clara, use a mais provável ou "Outros"; não pergunte só por isso.
- "criar_evento": a pessoa quer começar ou criar uma viagem ou evento ("vou viajar pra Alemanha, cria a viagem"). Ponha em "evento" um nome curto (ex.: "Viagem Alemanha"). Se a frase também tiver gastos, ponha-os em "gastos" com esse evento.
- "encerrar_evento": a pessoa diz que o evento ativo acabou ("voltei da viagem", "terminou a festa"). Ponha o nome em "evento".
- "total_evento": a pessoa pergunta quanto gastou num evento. Ponha em "evento" o nome exato do evento existente mais parecido. O app calcula o total; em "resposta" diga só algo curto como "Aqui está o resumo da viagem."
- "consultar": a pessoa faz uma PERGUNTA sobre os gastos dela ("quanto gastei com comida esse mês?", "qual meu maior gasto da semana?", "quanto foi de uber em novembro?", "gastei mais que no mês passado?"). Você NÃO sabe os gastos e NÃO faz contas: só preencha "consulta" e o app calcula.
  consulta.titulo: título curto (ex.: "Alimentação em dezembro").
  consulta.inicio e consulta.fim: período em AAAA-MM-DD, inclusive. "esse mês" = do dia 1 do mês atual até hoje. "semana" = últimos 7 dias. "mês passado" = o mês anterior inteiro. Sem período falado, use os últimos 30 dias.
  consulta.categorias: as categorias perguntadas ("comida" = Alimentação e Mercado se não ficar claro; "transporte" = Transporte). Vazio = todas.
  consulta.busca: uma palavra para procurar na descrição quando a pessoa cita algo específico ("uber", "ifood"). Senão "".
  consulta.evento: nome exato de um evento existente se a pergunta for sobre ele. Senão "".
  consulta.tipo: "maiores" para maior/maiores gastos; "por_categoria" para "em que eu mais gasto"/"onde gasto mais"; "comparar" para comparar dois períodos (ponha o segundo período em comparar_inicio e comparar_fim); senão "total".
  Em "resposta" diga só algo curto como "Vou ver."
- "definir_fixos": a pessoa informa algo que se repete TODO MÊS: renda ("meu salário é 5 mil e cai dia 5", "ganho 800 de freela todo dia 20") ou gasto fixo ("aluguel 1500 todo dia 10", "pago Netflix 55,90 por mês"). Ponha cada um em "fixos": tipo "renda" ou "gasto", descricao curta ("Salário", "Aluguel"), valor em reais, categoria (para renda use "Outros"), dia do mês (1 a 31; se não disser, use 1), e "ate": o último mês em que ele acontece, no formato AAAA-MM, quando a pessoa disser que tem fim ("até março do ano que vem" = o março seguinte; "por mais 3 meses" = conte a partir deste mês; "parcela de 200 em 5 vezes" = 5 meses a partir deste); sem fim, "". Em "resposta" confirme curto, dizendo até quando, se tiver fim. Um gasto de uma vez só NÃO é fixo: use "registrar".
  Salário, pró-labore, aposentadoria, pensão, bolsa e aluguel recebido são SEMPRE renda fixa que se repete todo mês, sem fim ("ate" = ""), mesmo que a pessoa fale só deste mês ("esse mês recebo 4 mil dia 15"). Só ponha fim quando ela disser claramente ("até março", "por mais 3 meses", "meu contrato acaba em junho").
  Se não der para saber se uma entrada de dinheiro se repete todo mês (ex.: "vou receber 2 mil de um freela dia 20", "recebo 500 de bônus"), use acao "perguntar": "Essa renda de R$ 2.000 cai todo mês ou é só desta vez?". Se for só desta vez, crie a renda com "ate" igual ao mês em que ela cai (assim entra só uma vez na projeção). Se cair todo mês, "ate" = "".
  Vários dias no mesmo mês: crie UM item para cada dia. "2 mil no dia 15 e 2 mil no dia 30" = dois itens de 2000 (dia 15 e dia 30).
  Se a pessoa disser um valor e vários dias sem deixar claro se é o valor de cada dia ou o total dividido ("ganho 5 mil no dia 15 e no dia 30"), use acao "perguntar": "São 5 mil em cada dia, ou 5 mil no total, metade em cada dia?". Quando ela responder, crie os itens.
  O ditado do iPhone às vezes escreve números como horário: "dia 15h02, mil" quer dizer "dia 15 e 2 mil"; "15h" quer dizer "dia 15". Nunca trate como horário.
- "remover_fixo": a pessoa diz que um fixo acabou ("cancelei a Netflix", "não pago mais academia"). Ponha em "fixos" um item com a descricao dele (valor 0, dia 1, tipo certo).
  Fixos já cadastrados: ${fixosTxt}.
- Para perguntas como "quanto sobra esse mês?", "como estou esse mês?", "vou fechar no azul?": acao "consultar" com consulta.tipo "saldo_mes" e o período do mês perguntado.
- "definir_saldo": a pessoa diz quanto dinheiro tem AGORA na conta ("hoje tenho 1000 reais", "meu saldo é 2.350", "tenho 500 na conta"). Ponha o valor em "saldo" (pode ser negativo se ela disser que está no vermelho). Se a mesma frase também trouxer renda ou fixos, ponha-os em "fixos" que o app guarda os dois. Em "resposta" confirme curto.
- Para PROJEÇÕES ("quanto vou ter no fim do mês?", "quanto vou ter em março?", "faz uma projeção até junho"): acao "consultar" com consulta.tipo "projecao", consulta.inicio = hoje e consulta.fim = a data final (o último dia do mês citado; "fim do mês" = último dia deste mês; sem data, fim deste mês). Aqui fim PODE ser no futuro. O app faz a conta com saldo, rendas e fixos.
  Se a frase traz saldo, renda ou fixos E pede projeção, use "definir_saldo" (com "fixos" preenchido) e ponha consulta.tipo "projecao" com a data final: o app guarda e já mostra a projeção.
- "criar_objetivo": a pessoa quer juntar dinheiro para algo ("quero viajar pra Alemanha em setembro do ano que vem", "quero trocar de carro até dezembro", "quero juntar 20 mil pra reserva"). Preencha "objetivo":
  nome curto ("Viagem Alemanha"); prazo AAAA-MM-DD (o dia 1 do mês citado, salvo se disser o dia; "ano que vem" = ${Number(hoje.slice(0, 4)) + 1}); guardado = quanto já tem guardado para isso (0 se não disser); valor = custo total em reais.
  Se a pessoa disser o valor, use-o com estimativa false.
  Se NÃO disser o valor, converse antes de estimar: use acao "perguntar" com UMA pergunta curta que ajude a estimar (para viagem: quantos dias, quantas pessoas e se já tem passagem; para outras coisas: o que for essencial), e diga que pode estimar se ela preferir. Quando ela responder (ou pedir para você estimar), use "criar_objetivo" com uma estimativa realista em reais pelos preços atuais que você conhece, estimativa true, e em "detalhes" a conta resumida em uma linha (ex.: "Passagem R$ 5.000 + hotel 10 noites R$ 4.000 + comida e passeios R$ 4.000"). Se faltar o prazo, pergunte.
  O app calcula quanto guardar por mês; em "resposta" diga só algo curto como "Montei o plano da Viagem Alemanha."
- "guardar_objetivo": a pessoa conta que separou dinheiro para um objetivo ("guardei 500 pra viagem", "já tenho 3 mil pra viagem"). objetivo.nome = nome exato do objetivo existente mais parecido; objetivo.guardado = o valor falado; objetivo.estimativa = true se ela disse o TOTAL que já tem ("já tenho 3 mil"), false se disse quanto acrescentou ("guardei mais 500"). valor 0, prazo "".
- "remover_objetivo": a pessoa desistiu ou já realizou ("desisti do carro", "já fiz a viagem"). objetivo.nome = nome exato.
- "ver_objetivo": a pessoa pergunta como está um objetivo ("como está a viagem?", "quanto falta pra Alemanha?", "vou conseguir?"). objetivo.nome = nome exato (ou "" para todos).
- "perguntar": quando falta o valor ou não dá para entender. Faça uma pergunta curta em "resposta" e deixe "gastos" vazio.
- "nada": quando a frase não é nenhum desses casos (ex.: "oi"). Responda curto em "resposta".
Quando a acao não usar um campo, deixe "gastos" e "fixos" vazios, "saldo" 0, "objetivo" com textos vazios, números 0 e estimativa false, "evento" como "" e "consulta" com textos vazios, listas vazias e tipo "total".

"resposta" é uma frase curta e simpática em português do Brasil, que o app mostra na tela. Ao registrar, confirme o que anotou, por exemplo "Anotei R$ 35,00 de almoço na Viagem Alemanha."`;
}

// Cotação de um dia pelo Frankfurter (grátis, sem chave). Guarda em memória para não repetir.
const cotacoes = new Map();
async function cotacao(moeda, data) {
  const chave = moeda + data;
  if (cotacoes.has(chave)) return cotacoes.get(chave);
  const tentativas = [
    `https://api.frankfurter.dev/v1/${data}?base=${moeda}&symbols=BRL`,
    `https://api.frankfurter.dev/v2/rates?date=${data}&base=${moeda}&quotes=BRL`,
  ];
  for (const url of tentativas) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const j = await r.json();
      const achar = (o) => {
        if (!o || typeof o !== 'object') return null;
        if (o.rates && typeof o.rates.BRL === 'number') return o.rates.BRL;
        if (Array.isArray(o)) { for (const x of o) { const v = achar(x); if (v) return v; } return null; }
        if ((o.quote === 'BRL' || o.symbol === 'BRL') && typeof o.rate === 'number') return o.rate;
        if (o.data) return achar(o.data);
        return null;
      };
      const taxa = achar(j);
      if (taxa > 0) { cotacoes.set(chave, taxa); return taxa; }
    } catch (e) { /* tenta a próxima */ }
  }
  return null;
}

let cliente = null;
function obterCliente() {
  if (!cliente) cliente = new Anthropic({ maxRetries: 1, timeout: 20000 });
  return cliente;
}

// O ditado do iPhone às vezes transforma números em horário: "dia 15 e 2 mil" vira "dia 15h02, mil".
export function arrumarDitado(t) {
  return t
    .replace(/\b(\d{1,2})h0?(\d{1,3})\s*,?\s*(mil|reais|real|conto|euros?|d[oó]lares?)\b/gi, '$1 e $2 $3')
    .replace(/\b(dia|dias)\s+(\d{1,2})h(\d{2})\b/gi, '$1 $2 e $3')
    .replace(/\b(dia|dias)\s+(\d{1,2})h\b/gi, '$1 $2')
    .replace(/\b(\d{1,2}):(\d{2})\s*,?\s*(mil)\b/gi, '$1 e $2 $3');
}

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' });

  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ erro: 'sem-chave' });
  if (!(await exigirConta(req, res))) return;

  const corpo = lerCorpo(req);
  const frase = arrumarDitado(String(corpo.frase || '').slice(0, 500).trim());
  if (!frase) return res.status(400).json({ erro: 'vazio' });

  const hojeServidor = new Date().toISOString().slice(0, 10);
  const hoje = /^\d{4}-\d{2}-\d{2}$/.test(corpo.hoje || '') ? corpo.hoje : hojeServidor;
  const eventos = (Array.isArray(corpo.eventos) ? corpo.eventos : [])
    .filter(e => typeof e === 'string').map(e => e.slice(0, 60)).slice(-30);
  const fixosNomes = (Array.isArray(corpo.fixos) ? corpo.fixos : [])
    .filter(e => typeof e === 'string').map(e => e.slice(0, 60)).slice(0, 40);
  const objetivosNomes = (Array.isArray(corpo.objetivos) ? corpo.objetivos : [])
    .filter(e => typeof e === 'string').map(e => e.slice(0, 80)).slice(0, 20);
  const saldoTxt = typeof corpo.saldo === 'string' ? corpo.saldo.slice(0, 80) : '';
  const ativo = typeof corpo.evento_ativo === 'string' ? corpo.evento_ativo.slice(0, 60) : '';

  // Conversa: as últimas trocas (quando o app fez uma pergunta e a pessoa respondeu).
  const historico = Array.isArray(corpo.historico) ? corpo.historico.slice(-6) : [];
  const messages = [];
  for (const h of historico) {
    if (h && (h.papel === 'usuario' || h.papel === 'app') && typeof h.texto === 'string') {
      const role = h.papel === 'usuario' ? 'user' : 'assistant';
      const texto = h.texto.slice(0, 500);
      if (messages.length && messages[messages.length - 1].role === role) messages[messages.length - 1].content += '\n' + texto;
      else messages.push({ role, content: texto });
    }
  }
  if (messages.length && messages[0].role === 'assistant') messages.shift();
  if (messages.length && messages[messages.length - 1].role === 'user') messages[messages.length - 1].content += '\n' + frase;
  else messages.push({ role: 'user', content: frase });

  try {
    const resposta = await obterCliente().messages.parse({
      model: process.env.MODELO_IA || 'claude-haiku-5-5',
      max_tokens: 4000,
      system: montarSistema(hoje, eventos, ativo, fixosNomes, saldoTxt, objetivosNomes),
      output_config: { effort: process.env.ESFORCO_IA || 'medium', format: zodOutputFormat(Resposta) },
      messages,
    });
    if (resposta.stop_reason === 'refusal' || !resposta.parsed_output) {
      return res.status(200).json({ acao: 'perguntar', gastos: [], resposta: 'Não entendi. Pode repetir?' });
    }
    const saida = resposta.parsed_output;
    // Só aceita gastos com valor positivo e razoável.
    saida.gastos = saida.gastos.filter(g => g.valor > 0 && g.valor < 1000000)
      .map(g => ({
        ...g,
        valor: Math.round(g.valor * 100) / 100,
        data: /^\d{4}-\d{2}-\d{2}$/.test(g.data) && g.data <= hoje ? g.data : hoje,
        evento: (g.evento || '').trim().slice(0, 60),
      }));
    saida.evento = (saida.evento || '').trim().slice(0, 60);
    // Converte moeda estrangeira para reais pela cotação do dia do gasto.
    for (const g of saida.gastos) {
      if (g.moeda && g.moeda !== 'BRL') {
        const taxa = await cotacao(g.moeda, g.data);
        if (!taxa) {
          return res.status(200).json({ acao: 'perguntar', gastos: [], evento: '',
            resposta: `Não consegui a cotação do ${g.moeda} em ${g.data.split('-').reverse().join('/')}. Quanto foi em reais?` });
        }
        g.valor_original = g.valor;
        g.cotacao = Math.round(taxa * 10000) / 10000;
        g.valor = Math.round(g.valor * taxa * 100) / 100;
      }
    }
    if (saida.acao === 'registrar' && !saida.gastos.length) saida.acao = 'perguntar';
    const conversa = messages.map(m => m.content).join(' ');
    const temFim = /\bat[ée]\b|por mais|vezes|parcela|meses|termina|acaba|[uú]ltim[oa]|fim\b|desta vez|dessa vez|uma vez|s[oó] (esse|este|nesse|neste)/i.test(conversa);
    saida.fixos = (saida.fixos || []).map(f => ({
      ...f, descricao: (f.descricao || '').trim().slice(0, 60),
      valor: Math.round(Math.max(0, f.valor) * 100) / 100, dia: Math.max(1, Math.min(31, f.dia || 1)),
      // Só aceita data de fim quando a frase (ou a conversa) fala de fim; evita salário "só deste mês".
      ate: /^\d{4}-\d{2}$/.test(f.ate || '') && f.ate >= hoje.slice(0, 7) && temFim ? f.ate : '',
    })).filter(f => f.descricao);
    if (saida.acao === 'definir_fixos' && !saida.fixos.some(f => f.valor > 0)) saida.acao = 'perguntar';
    if (saida.acao === 'remover_fixo' && !saida.fixos.length) saida.acao = 'perguntar';
    if (saida.objetivo) {
      const o = saida.objetivo;
      o.nome = (o.nome || '').trim().slice(0, 60);
      o.valor = Math.round(Math.max(0, o.valor || 0) * 100) / 100;
      o.guardado = Math.round(Math.max(0, o.guardado || 0) * 100) / 100;
      o.detalhes = (o.detalhes || '').trim().slice(0, 300);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.prazo || '')) o.prazo = '';
      if (saida.acao === 'criar_objetivo' && (!o.nome || !o.valor || !o.prazo || o.prazo <= hoje)) {
        saida.acao = 'perguntar';
        saida.resposta = !o.prazo || o.prazo <= hoje ? 'Até quando você quer conseguir isso?'
          : !o.valor ? 'Quanto você imagina gastar? Se preferir, me dê alguns detalhes que eu estimo.' : 'Qual é o objetivo?';
      }
      if (['guardar_objetivo', 'remover_objetivo'].includes(saida.acao) && !o.nome) saida.acao = 'perguntar';
      if (saida.acao === 'guardar_objetivo' && !o.guardado) saida.acao = 'perguntar';
    }
    if (saida.acao === 'perguntar' && !(saida.resposta || '').trim()) saida.resposta = 'Pode me dar mais detalhes?';
    saida.saldo = Math.round((Number(saida.saldo) || 0) * 100) / 100;
    if (saida.acao === 'definir_saldo') saida.fixos = saida.fixos.filter(f => f.valor > 0);
    if (saida.consulta && saida.consulta.tipo === 'projecao') {
      const c = saida.consulta, ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
      const fimMes = (() => { const d = new Date(hoje + 'T12:00:00Z'); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); })();
      if (!ok(c.fim) || c.fim < hoje) c.fim = fimMes;
      c.inicio = hoje; c.titulo = (c.titulo || 'Projeção').trim().slice(0, 60);
    } else if (saida.acao === 'consultar') {
      const c = saida.consulta, ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
      if (!ok(c.fim) || c.fim > hoje) c.fim = hoje;
      if (!ok(c.inicio) || c.inicio > c.fim) { const d = new Date(c.fim + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 29); c.inicio = d.toISOString().slice(0, 10); }
      if (c.tipo === 'comparar' && !(ok(c.comparar_inicio) && ok(c.comparar_fim))) c.tipo = 'total';
      c.busca = (c.busca || '').trim().slice(0, 40);
      c.evento = (c.evento || '').trim().slice(0, 60);
      c.titulo = (c.titulo || 'Seus gastos').trim().slice(0, 60);
    }
    if (['criar_evento', 'encerrar_evento', 'total_evento'].includes(saida.acao) && !saida.evento) saida.acao = 'perguntar';
    saida.modelo = resposta.model;
    return res.status(200).json(saida);
  } catch (e) {
    const detalhe = String((e && e.message) || e).slice(0, 300);
    if (e instanceof Anthropic.AuthenticationError) return res.status(500).json({ erro: 'chave', detalhe });
    if (e instanceof Anthropic.PermissionDeniedError) return res.status(500).json({ erro: 'chave', detalhe });
    if (e instanceof Anthropic.RateLimitError) return res.status(503).json({ erro: 'limite', detalhe });
    if (e instanceof Anthropic.APIError) {
      const semCredito = /credit|billing|balance/i.test(detalhe);
      return res.status(502).json({ erro: semCredito ? 'credito' : 'ia', status: e.status, detalhe });
    }
    return res.status(500).json({ erro: 'interno', detalhe });
  }
}
