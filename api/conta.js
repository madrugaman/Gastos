// Contas por pessoa: criar (com código de convite), entrar e sair.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { redis, lerCorpo, hash, temBanco } from './_comum.js';

const UM_ANO = 365 * 24 * 3600;

function nomeValido(n) { return /^[a-z0-9._-]{3,20}$/.test(n); }
function senhaHash(senha, sal) { return scryptSync(senha, sal, 32).toString('hex'); }

async function novaSessao(nome) {
  const token = randomBytes(32).toString('hex');
  await redis(['SET', 'sessao:' + hash(token), nome, 'EX', UM_ANO]);
  return token;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'use POST' });
  if (!temBanco()) return res.status(501).json({ erro: 'sem-banco' });
  const corpo = lerCorpo(req) || {};
  const acao = corpo.acao;
  const nome = String(corpo.nome || '').trim().toLowerCase();
  const senha = String(corpo.senha || '');

  try {
    if (acao === 'sair') {
      const token = String(req.headers['x-sessao'] || '');
      if (token) await redis(['DEL', 'sessao:' + hash(token)]);
      return res.status(200).json({ ok: true });
    }
    if (!nomeValido(nome)) return res.status(400).json({ erro: 'nome' });
    if (senha.length < 4 || senha.length > 100) return res.status(400).json({ erro: 'senha' });

    if (acao === 'criar') {
      const convite = (process.env.APP_CODIGO || process.env.CODIGO_APP || '').trim().toLowerCase();
      if (!convite) return res.status(500).json({ erro: 'sem-codigo' });
      if (String(corpo.convite || '').trim().toLowerCase() !== convite) return res.status(403).json({ erro: 'convite' });
      const sal = randomBytes(16).toString('hex');
      const ok = await redis(['SET', 'conta:' + nome, JSON.stringify({ sal, hash: senhaHash(senha, sal), criado: new Date().toISOString() }), 'NX']);
      if (!ok) return res.status(409).json({ erro: 'existe' });
      return res.status(200).json({ nome, sessao: await novaSessao(nome) });
    }

    if (acao === 'entrar') {
      const tent = 'tentativas:' + nome;
      const n = await redis(['INCR', tent]);
      if (n === 1) await redis(['EXPIRE', tent, 3600]);
      if (n > 10) return res.status(429).json({ erro: 'tentativas' });
      const conta = await redis(['GET', 'conta:' + nome]);
      if (!conta) return res.status(401).json({ erro: 'errado' });
      const c = JSON.parse(conta);
      const a = Buffer.from(senhaHash(senha, c.sal), 'hex'), b = Buffer.from(c.hash, 'hex');
      if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ erro: 'errado' });
      await redis(['DEL', tent]);
      return res.status(200).json({ nome, sessao: await novaSessao(nome) });
    }
    return res.status(400).json({ erro: 'acao' });
  } catch (e) {
    return res.status(502).json({ erro: 'banco', detalhe: String(e.message || e).slice(0, 200) });
  }
}
