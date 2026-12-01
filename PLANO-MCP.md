# Plano: MCP para o Claude organizar os registros do Meu Controle

Objetivo: o Claude (no claude.ai, no app de celular/desktop e no Claude Code) poder **ler e arrumar** os dados do app —
buscar lançamentos, recategorizar em lote, corrigir descrições, criar/apagar lançamentos, mexer em planos e na lista de
compras — direto pela conversa, com segurança e sem sair do plano grátis.

Status: **adiado pelo Gustavo (dez/2026)** — só o plano, nada implementado. Não retomar sem ele pedir.

---

## 1. Como fica

```
Claude (claude.ai / celular / Desktop / Claude Code)
        │  conector personalizado (MCP remoto, HTTPS)
        ▼
Cloudflare Worker "appgustavo-mcp"  ──►  Firestore (mesmo projeto do app)
   /mcp  (MCP por HTTP)                    lancamentos, planos, categorias, compras…
        │
        └─ grava um registro de cada mudança (coleção mcp_log) → dá para desfazer
```

- **Onde roda:** um **segundo Worker no Cloudflare** (a conta que já publica o site), pasta `mcp/` neste repositório,
  com `wrangler.jsonc` próprio. Grátis (~100 mil pedidos/dia; o uso aqui é de dezenas).
- **Protocolo:** MCP pelo transporte HTTP ("Streamable HTTP"): `POST /mcp` com JSON-RPC (`initialize`, `tools/list`,
  `tools/call`). Dá para escrever à mão, em JavaScript puro, sem dependências e sem etapa de build (mesma regra do app).
- **Acesso ao Firestore:** pela API REST do Firestore, com uma **conta de serviço** do Firebase. O Worker assina o
  token (RS256 com WebCrypto) e pede o acesso ao Google. A conta de serviço **ignora as regras do Firestore**, então a
  proteção fica toda na chave do conector (abaixo).
- **Os aparelhos veem na hora:** o app já escuta o Firestore (`onSnapshot`), então o que o Claude muda aparece sozinho.

## 2. Segurança

- **Chave do conector:** o Worker só responde com o cabeçalho `x-api-key` certo (segredo `MCP_CHAVE` no Cloudflare).
  O claude.ai aceita mandar chave fixa em cabeçalho em conector personalizado ("x-api-key" funciona em qualquer conector).
  Depois, se quiser, dá para trocar por login com OAuth (Google, só o e-mail do Gustavo e da Sara).
- **Segredos só no Cloudflare:** a chave da conta de serviço e a `MCP_CHAVE` ficam em "Secrets" do Worker. Nada no
  repositório, nada no chat.
- **Mudanças com rede de proteção:**
  - Toda ferramenta que grava tem `simular` (padrão **sim**): devolve o "antes → depois" sem gravar. O Claude mostra,
    você confirma, e ele chama de novo com `simular: false`.
  - Cada aplicação grava em `mcp_log` (antes/depois de cada documento) e devolve um `id` → ferramenta `desfazer`.
  - Limite de 200 documentos por chamada; apagar exige `confirmar: true`.
  - Lançamentos alterados ganham `editadoPor: "claude"` e `editadoEm` (o app pode mostrar/filtrar).
- **Pesquisa (Research) do claude.ai** pode chamar ferramentas sem pedir aprovação: lá, deixar desligadas as de gravar.

## 3. Ferramentas (primeira versão)

Leitura:
| Ferramenta | O que faz |
|---|---|
| `resumo_financeiro` (mês) | receitas, despesas, saldo, por categoria, maiores gastos, previsão (a mesma conta do app) |
| `buscar_lancamentos` (texto, de, até, categoria, tipo, banco, titular, valor, limite) | igual à busca do app, até 500 |
| `listar_categorias` | categorias com tipo, ícone e quantos lançamentos cada uma tem |
| `listar_planos` / `listar_agendados` / `lista_de_compras` | o que existe hoje |

Gravação (sempre com `simular`):
| Ferramenta | O que faz |
|---|---|
| `atualizar_lancamentos` ([{id, desc?, categoria?, fixo?, tipo?}]) | arruma em lote (ex.: "todos os 'IFOOD' para Alimentação") |
| `criar_lancamentos` / `apagar_lancamentos` | com checagem de duplicado (mesma origem ou valor/data) |
| `criar_categoria` / `mover_categoria` | igual à tela de Categorias (mover leva os lançamentos junto) |
| `adicionar_compras` / `atualizar_plano` | lista de compras e planos (aporte, meta, data) |
| `desfazer` (id do registro) | volta tudo de uma aplicação |

Exemplos de uso na conversa: "revisa as categorias de novembro e arruma o que estiver em Outros", "junta 'Uber' e
'Uber Trip' numa descrição só", "quanto foi de mercado por semana nos últimos 3 meses?", "apaga os lançamentos duplicados".

## 4. Cuidados com os limites grátis

- **Firestore (Spark):** ~50 mil leituras/dia. Toda busca filtra por período no próprio Firestore (padrão: 90 dias,
  máximo 1 ano) e só depois filtra o texto no Worker. Nada de ler a coleção inteira a cada pergunta.
- **Cloudflare Workers:** ~100 mil pedidos/dia e 10 ms de CPU por pedido no plano grátis: o token do Google fica em
  cache (KV ou memória do Worker) por ~50 min; respostas enxutas.
- **Claude:** o conector é usado dentro da sua assinatura do Claude; não chama a API paga da Anthropic nem o Gemini.
- Sem gatilhos/relógios: o MCP só roda quando o Claude chama.

## 5. Passo a passo (quando for fazer)

Fase 1 — só leitura (1 sessão):
1. Código em `mcp/worker.js` (MCP + ferramentas de leitura) e teste em `tests/mcp.js` com Firestore simulado.
2. **Gustavo:** Firebase → Configurações do projeto → Contas de serviço → **Gerar nova chave privada** (baixa um .json;
   é senha). Cloudflare → Workers → criar "appgustavo-mcp" ligado a este repositório (pasta `mcp/`) → Settings →
   Variables and Secrets → `FIREBASE_SA` (cole o conteúdo do .json) e `MCP_CHAVE` (uma senha longa).
3. **Gustavo:** claude.ai → Customize → Connectors → **+ Add → Add custom connector** → URL
   `https://appgustavo-mcp.<subdominio>.workers.dev/mcp`, autenticação "No sign in" + cabeçalho `x-api-key` com a
   `MCP_CHAVE`. (Plano grátis do Claude: 1 conector personalizado.) No Claude Code:
   `claude mcp add --transport http meu-controle <URL> --header "x-api-key: <MCP_CHAVE>"`.
4. Testar: "qual foi meu maior gasto em novembro?".

Fase 2 — gravação com simular + registro + desfazer (1 sessão), testes de cada ferramenta.

Fase 3 — extras: login OAuth no lugar da chave fixa, tela "Mudanças do Claude" no app (lista o `mcp_log` com desfazer),
regras de categorização salvas ("tudo que tiver IFOOD → Alimentação", usadas também na importação do banco).

## 6. Pontos a confirmar na hora de fazer

- Transporte exato que o conector do claude.ai usa hoje (a página de ajuda não diz; implementar o "Streamable HTTP" do
  MCP, que é o atual, e testar com o MCP Inspector antes de ligar no claude.ai).
- Formato exato da opção de cabeçalho com chave fixa no formulário do conector (a ajuda cita "x-api-key").
- Regras do Firestore: a conta de serviço passa por cima delas — conferir que nada no app depende disso.
