// Funções usadas por várias rotas: banco (Upstash Redis) e quem está usando o app.
import { createHash } from 'node:crypto';

const URL_REDIS = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN_REDIS = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const temBanco = () => !!(URL_REDIS && TOKEN_REDIS);

export async function redis(comando) {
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

export function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return null; }
}

export const hash = (t) => createHash('sha256').update(String(t)).digest('hex');

// Devolve o nome da conta dona da sessão, ou null.
export async function quemE(req) {
  const token = String(req.headers['x-sessao'] || '').trim();
  if (!token || token.length < 20 || !temBanco()) return null;
  const nome = await redis(['GET', 'sessao:' + hash(token)]);
  return nome || null;
}

// Limite diário de uso da IA por conta, para proteger o crédito.
export async function usarCota(nome, peso = 1) {
  const dia = new Date().toISOString().slice(0, 10);
  const chave = 'uso:' + nome + ':' + dia;
  const n = await redis(['INCRBY', chave, peso]);
  if (n === peso) await redis(['EXPIRE', chave, 172800]);
  const limite = parseInt(process.env.LIMITE_IA_DIA || '150', 10);
  return n <= limite;
}

// Para rotas que gastam IA: confere a sessão e a cota. Responde o erro e devolve null se não puder.
export async function exigirConta(req, res) {
  if (!temBanco()) { res.status(501).json({ erro: 'sem-banco' }); return null; }
  let nome;
  try { nome = await quemE(req); } catch (e) { res.status(502).json({ erro: 'banco' }); return null; }
  if (!nome) { res.status(401).json({ erro: 'sessao' }); return null; }
  try {
    if (!(await usarCota(nome))) { res.status(429).json({ erro: 'cota' }); return null; }
  } catch (e) { /* se o contador falhar, deixa usar */ }
  return nome;
}
