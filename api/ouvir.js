// Transcreve o áudio gravado no app usando o AI Gateway da Vercel.
// Autentica com o token OIDC que a Vercel entrega a cada chamada (sem chave nova).
const MODELO = process.env.MODELO_VOZ || 'openai/gpt-4o-mini-transcribe';
const URL_GATEWAY = 'https://ai-gateway.vercel.sh/v4/ai/transcription-model';
const DICA = 'Anotações de gastos em português do Brasil, com valores em reais e datas. ' +
  'Exemplos: "gastei 35 reais no almoço", "2 mil reais no dia 15 e 2 mil reais no dia 30", "25 e 63 euros".';

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

async function transcrever(token, audio, mediaType, comOpcoes) {
  const corpo = { audio, mediaType };
  if (comOpcoes) corpo.providerOptions = { openai: { language: 'pt', prompt: DICA } };
  const r = await fetch(URL_GATEWAY, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'ai-gateway-protocol-version': '0.0.1',
      'ai-transcription-model-specification-version': '4',
      'ai-model-id': MODELO,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' });
  const codigo = (process.env.APP_CODIGO || process.env.CODIGO_APP || '').trim();
  const recebido = String(req.headers['x-codigo'] || '').trim();
  if (!codigo || recebido.toLowerCase() !== codigo.toLowerCase()) return res.status(401).json({ erro: 'codigo' });

  const token = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return res.status(501).json({ erro: 'sem-gateway' });

  const corpo = lerCorpo(req);
  const audio = typeof corpo.audio === 'string' ? corpo.audio : '';
  const mediaType = typeof corpo.mediaType === 'string' ? corpo.mediaType.split(';')[0] : 'audio/mp4';
  if (!audio) return res.status(400).json({ erro: 'vazio' });
  if (audio.length > 3_000_000) return res.status(413).json({ erro: 'grande' });

  try {
    let r = await transcrever(token, audio, mediaType, true);
    if (!r.ok && r.status === 400) r = await transcrever(token, audio, mediaType, false); // opção não aceita
    if (!r.ok) return res.status(502).json({ erro: 'voz', status: r.status, detalhe: JSON.stringify(r.j).slice(0, 300) });
    return res.status(200).json({ texto: String(r.j.text || '').trim(), modelo: MODELO });
  } catch (e) {
    return res.status(502).json({ erro: 'voz', detalhe: String(e.message || e).slice(0, 200) });
  }
}
