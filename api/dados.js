// Cópia dos gastos na nuvem, separada por conta (Upstash Redis, criado pela Vercel).
// GET devolve a cópia guardada; PUT guarda uma nova. Precisa estar logado.
import { redis, lerCorpo, quemE, temBanco } from './_comum.js';

const LIMITE = 2_000_000; // ~2 MB, muito acima de anos de gastos

export default async function handler(req, res) {
  if (!temBanco()) return res.status(501).json({ erro: 'sem-banco' });
  let nome;
  try { nome = await quemE(req); } catch (e) { return res.status(502).json({ erro: 'banco' }); }
  if (!nome) return res.status(401).json({ erro: 'sessao' });
  const chave = 'gastos:u:' + nome;

  try {
    if (req.method === 'GET') {
      const valor = await redis(['GET', chave]);
      return res.status(200).json({ nome, dados: valor ? JSON.parse(valor) : null });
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
