# Gastos

App de controle de gastos por voz. Fale "gastei 35 reais no almoço" e o app guarda o valor e a categoria.

- Funciona no Safari do iPhone (adicione à Tela de Início).
- Os gastos ficam guardados só no aparelho. Use "Exportar planilha" para ter uma cópia.
- Com o servidor na Vercel, uma IA (Claude Haiku) entende frases livres e pergunta quando falta algo.
  Sem o servidor (ex.: GitHub Pages), o app usa regras simples.

## Configuração na Vercel
Variáveis de ambiente:
- `ANTHROPIC_API_KEY`: chave da API da Anthropic.
- `APP_CODIGO`: senha que o app pede na primeira vez, para que ninguém mais use o crédito.
