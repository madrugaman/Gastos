// Recebe a frase falada e pede para a IA (Claude Haiku) entender o gasto.
// A chave da IA fica só aqui no servidor (variável ANTHROPIC_API_KEY na Vercel).
// APP_CODIGO é uma senha simples para que estranhos não usem o seu crédito.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

export const CATEGORIAS = ['Alimentação', 'Mercado', 'Transporte', 'Casa', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Cuidados pessoais', 'Outros'];

const Resposta = z.object({
  acao: z.enum(['registrar', 'perguntar', 'nada']),
  gastos: z.array(z.object({
    valor: z.number(),
    categoria: z.enum(CATEGORIAS),
    descricao: z.string(),
    dias_atras: z.number().int(),
  })),
  resposta: z.string(),
});

const SISTEMA = `Você é o assistente de um app brasileiro de anotar gastos por voz.
O texto do usuário vem do reconhecimento de voz do iPhone e pode ter erros, palavras repetidas ou números escritos por extenso.

Sua tarefa: descobrir os gastos que a pessoa quer anotar.
- valor em reais (número com até 2 casas). "58 e 90", "cinquenta e oito e noventa" ou "58,90" = 58.90. "uns 30" = 30. "dez conto" = 10.
- categoria: uma de ${CATEGORIAS.join(', ')}.
- descricao: 1 a 4 palavras em português, com a primeira letra maiúscula (ex.: "Almoço", "Uber para o trabalho").
- dias_atras: 0 para hoje, 1 para ontem, 2 para anteontem, e assim por diante.
- Uma frase pode ter vários gastos ("20 no café e 15 no uber").

Escolha a acao:
- "registrar": quando todo gasto tem valor. Se a categoria não estiver clara, use a mais provável ou "Outros"; não pergunte só por isso.
- "perguntar": quando falta o valor ou não dá para entender. Faça uma pergunta curta em "resposta" e deixe "gastos" vazio.
- "nada": quando a frase não é um gasto (ex.: "oi", "obrigado"). Responda curto em "resposta".

"resposta" é uma frase curta e simpática em português do Brasil, que o app mostra na tela. Ao registrar, confirme o que anotou, por exemplo "Anotei R$ 35,00 de almoço."`;

let cliente = null;
function obterCliente() {
  if (!cliente) cliente = new Anthropic({ maxRetries: 1, timeout: 20000 });
  return cliente;
}

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' });

  const codigo = (process.env.APP_CODIGO || process.env.CODIGO_APP || '').trim(); // aceita os dois nomes
  if (!codigo) return res.status(500).json({ erro: 'sem-codigo' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ erro: 'sem-chave' });
  const recebido = String(req.headers['x-codigo'] || '').trim();
  if (recebido.toLowerCase() !== codigo.toLowerCase()) return res.status(401).json({ erro: 'codigo' });

  const corpo = lerCorpo(req);
  const frase = String(corpo.frase || '').slice(0, 500).trim();
  if (!frase) return res.status(400).json({ erro: 'vazio' });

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
      model: 'claude-haiku-5-5',
      max_tokens: 2000,
      system: SISTEMA,
      output_config: { effort: 'low', format: zodOutputFormat(Resposta) },
      messages,
    });
    if (resposta.stop_reason === 'refusal' || !resposta.parsed_output) {
      return res.status(200).json({ acao: 'perguntar', gastos: [], resposta: 'Não entendi. Pode repetir?' });
    }
    const saida = resposta.parsed_output;
    // Só aceita gastos com valor positivo e razoável.
    saida.gastos = saida.gastos.filter(g => g.valor > 0 && g.valor < 1000000)
      .map(g => ({ ...g, valor: Math.round(g.valor * 100) / 100, dias_atras: Math.max(0, Math.min(g.dias_atras, 60)) }));
    if (saida.acao === 'registrar' && !saida.gastos.length) saida.acao = 'perguntar';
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
