// Cópia dos gastos na nuvem (Upstash Redis, criado pela Vercel).
// GET devolve a cópia guardada; PUT guarda uma nova. Protegido pelo código do app.
import { createHash } from 'node:crypto';

const URL_REDIS = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN_REDIS = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const LIMITE = 2_000_000; // ~2 MB, muito acima de anos de gastos

async function redis(comando) {
  const r = await fetch(URL_REDIS, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN_REDIS, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando),
    signal: AbortSignal.timeout(8000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'redis ' + r.status);
  return j.result;
}

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return null; }
}

export default async function handler(req, res) {
  const codigo = (process.env.APP_CODIGO || process.env.CODIGO_APP || '').trim();
  if (!codigo) return res.status(500).json({ erro: 'sem-codigo' });
  const recebido = String(req.headers['x-codigo'] || '').trim();
  if (recebido.toLowerCase() !== codigo.toLowerCase()) return res.status(401).json({ erro: 'codigo' });
  if (!URL_REDIS || !TOKEN_REDIS) return res.status(501).json({ erro: 'sem-banco' });

  // A chave no banco é derivada do código, sem guardar o código em si.
  const chave = 'gastos:' + createHash('sha256').update(codigo.toLowerCase()).digest('hex').slice(0, 32);

  try {
    if (req.method === 'GET') {
      const valor = await redis(['GET', chave]);
      return res.status(200).json({ dados: valor ? JSON.parse(valor) : null });
    }
    if (req.method === 'PUT') {
      const corpo = lerCorpo(req);
      if (!corpo || typeof corpo !== 'object' || !Array.isArray(corpo.gastos)) return res.status(400).json({ erro: 'formato' });
      const texto = JSON.stringify(corpo);
      if (texto.length > LIMITE) return res.status(413).json({ erro: 'grande' });
      await redis(['SET', chave, texto]);
      return res.status(200).json({ ok: true, em: new Date().toISOString() });
    }
    return res.status(405).json({ erro: 'metodo' });
  } catch (e) {
    return res.status(502).json({ erro: 'banco', detalhe: String(e.message || e).slice(0, 200) });
  }
}
