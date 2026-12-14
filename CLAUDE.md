# Meu Controle — app pessoal do Gustavo

PWA em JavaScript puro (sem framework, sem build) para finanças pessoais e planejamento
(viagens/passeios, casamento, compra de casa e de carro). Interface e código em português (pt-BR).

## Como funciona

- **Site:** https://appgustavo.gustavo13bor.workers.dev — o Cloudflare (Workers com arquivos estáticos,
  `wrangler.jsonc` + `.assetsignore` + `_headers`) publica sozinho a cada commit na `main`. Saiu do
  Netlify em novembro/2026 por causa do limite de créditos do plano grátis.
- **Login e dados:** Firebase (projeto `projetogustavoapp-88b20`): login Google + Cloud Firestore.
  - Coleções: `lancamentos`, `planos` (dados compartilhados entre os usuários autorizados),
    `triagens` (triagem de extrato em andamento), `categorias` (categorias criadas/editadas),
    `agendados` (lançamentos futuros), `tarefas`/`pessoas` (calendário), `cotacoes`, `compras` e
    `acesso/permitidos` (campo `emails`: lista de quem pode entrar, editada só pelo console).
  - Regras em `firestore.rules`. Se mudarem, o Gustavo precisa colar no console do Firebase
    (aba Regras) — não há deploy automático das regras.
- **Modo local:** se `window.FIREBASE_CONFIG` for `null`, o app usa só `localStorage`.

## Arquivos

- `index.html`, `styles.css` — estrutura e visual (tema claro/escuro, celular/computador).
  Visual inspirado no app Toki: base preto/branco, degradê pastel, cards arredondados, botões em pílula.
  Telas no padrão de app de banco: cartão de saldo (`.hero`) com botão do olho para ocultar valores
  (`ui.oculto`; use `din()` para dinheiro na tela), atalhos (`.atalhos`), extrato por dia (`itemExtrato`).
  Animação de entrada só ao trocar de tela (classe `entrando` no `#app`); janelas viram "folha" no celular.
  Mascote: panda em `panda.js` (`PandaSVG` desenha humores/acessórios; `Mascote` cuida de reações,
  cochilo por inatividade e falas). Estilo chibi; poses por humor: deitado (preguiça/dormindo, com lua),
  ✌️ (feliz) e golpe de kung fu (bravo). Acessórios ficam no localStorage (`apg-panda`), por aparelho,
  e são escolhidos no "Provador do panda" da aba Configurações (`vSeuPanda`: cartões com mini pandas).
  `icons/panda.svg` e `icons/icon.svg` são gerados a partir do `PandaSVG`. Fonte Outfit em `fonts/`.
- Categorias: `CATS_PADRAO` (as que vêm com o app) + `db.categorias` (novas e alterações; coleção
  `categorias` no Firestore, em lote separado; sem a regra, ficam no aparelho em `apg-categorias`).
  Tela `vCategorias` (aba interna `categorias`, aberta por Finanças/Dados) e janela `modalCategoria`:
  nome, tipo (despesa/receita/ambos) e ícone (emoji da lista, emoji próprio ou imagem reduzida a 96px).
  Use `listaCategorias()`, `nomesCats(tipo)`, `iconeCat(nome, tipo)` (devolve HTML) e `opcoesCats()`.
  Renomear atualiza os lançamentos; excluir passa os lançamentos para "Outros".
  Escolha de categoria é feita pelo seletor próprio `seletorCat()` (botão + lista com ícones, em ordem
  alfabética e com busca; valor num input hidden que dispara "change"), não por <select>.
  A janela também tem "Mover lançamentos" (`moverLancs`): leva todos os lançamentos daquela categoria
  (cadastrada ou solta) para outra; os de tipo incompatível com o destino ficam onde estão.
- Categoria "Transferência entre contas" (`TRANSF`): aparece no extrato, mas fica fora de receitas,
  despesas e saldo (`contaNoSaldo`). **Pix entre o casal/as próprias contas = sempre transferência**: `nomesDaCasa()` (arrumar.js; primeiro +
  último nome do login, do campo "Nome completo no banco" de cada pessoa — `p.nomeBanco`, janela da pessoa em Configurações —, do nome da
  pessoa quando tem sobrenome e do dono das contas da Pluggy) vai em `Extrato.preparar(..., { nomesCasa })` → `entreCasa` no item: TRANSF,
  e o histórico/ML não troca (importação automática e triagem automática). Arrumar dados → "👫 Pix entre vocês" (`ehEntreCasa`: Pix/TED com o
  nome) corrige os antigos. **Fatura do cartão**: o pagamento só vira TRANSF quando as compras daquele cartão estão no app (`faturaViraTransf`:
  `bancoDaFatura` = banco citado no texto ou o da conta; `cartaoNoApp` = cartão lançado ou conectado na Pluggy); senão fica como despesa.
  Subcategorias da transferência (cadastradas pelo Gustavo: Pix no crédito, Pix entre contas, Pagamento da fatura): `subTransf(tipo)` acha pelo
  nome (fatura / crédito / entre|casal|contas); `porSubTransf` nas correções do Arrumar e na importação; `subTransfAuto(l)` no `confirmarItem`
  e no "Subcategoria pelo histórico" (preenche as antigas).
- `app.js` — toda a lógica e as telas. Navegação minimalista: **Início · Finanças · Planos · Agenda · Mais**.
  Início (`vInicio`) só tem o essencial: saldo do mês (com Despesa/Receita/Ver extrato), **Próximos compromissos**
  (`cartaoCompromissos`: triagem pendente, contas vencidas e dos próximos 7 dias, fatura do cartão, transações novas do
  banco, tarefas — até 6 linhas que levam à tela certa) e o **chat** (`chat.js`). "Mais" (`vMais`) junta Extratos, Conta
  corrente, Lançamentos futuros, Revisar categorias, Categorias, Cotações, Cidades e Configurações. Finanças tem só
  "+ Lançamento", "Buscar/Importar" e o menu "⋯ Mais" (`details.menu-mais`) com o resto; à direita, Bancos e cartões,
  Para onde foi o dinheiro e Parcelas. Telas abertas pelo "Mais" têm botão "← Mais"; as de Finanças, "← Finanças".
  Busca no Extrato (`#busca-lanc`, `ui.busca`, `casaBusca`): com 2+ letras procura em todos os meses (descrição, texto do banco,
  categoria, banco, titular, data e valor — "45,90"), até 300 resultados com totais; redesenha com atraso de 250 ms e devolve o foco.
  O estado fica em `db = { lancamentos, planos }`; toda mudança chama `salvar()` e `render()`.
- `chat.js` — **💬 Chat do Início** (Gemini pela ponte, `acao: 'ia'`): registra e responde perguntas. `instrucaoChat()` = `instrucaoIA('auto')` +
  formato `{resposta, lancamentos, tarefas}` + `resumoParaIA()` (totais por mês e categoria, onde mais gastou, últimos lançamentos,
  agendados, planos, bancos, agenda — nunca o extrato inteiro; ≤ 20 mil caracteres). Registros viram propostas com Salvar/Editar/✕
  (`salvarProposta`; tarefa sem hora abre a janela). Print de extrato: a IA devolve um item por linha (com `conta`: alelo/dinheiro e `recarga`;
  data sem ano → `dataSemFuturo`); `montarFilaIA` põe a conta (ALELO/DINHEIRO) e marca `_dup` o que já está no app (mesmo tipo/valor ±1 dia);
  "Salvar todos (N)" (`chatSalvarTodos`) grava os não duplicados; os sem subcategoria ficam para "Editar". Conversa só no aparelho (`apg-chat`, 40 últimas); manda as 6 últimas como contexto.
  Envio pelo próprio listener (`#chat-form`, sem `data-f`); `desenharChat()` redesenha só a conversa.
  Anexo (`anexarChat`): 📎/＋, **colar** (evento `paste` com imagem/PDF quando não há janela aberta; Ctrl+V no PC, "Colar" no celular) e
  arrastar para `.chat`/`.tk`; miniatura em `#chat-anexo` (`htmlAnexo`/`mostrarAnexo`, ✕ = `data-chat-tirar`). A janela "Com IA" também aceita colar.
  "🗑️ Limpar" (`botaoLimpar`, `chatLimpar`) no topo do chat (PC e celular), escondido quando a conversa está vazia.
  **Celular (≤ 760 px, com IA pronta): o Início é só a conversa** (`vInicioChat`, `celular()`; troca ao redimensionar): panda + saudação
  (`saudacao`) + o 1º compromisso destacado quando a conversa está vazia (`tkVazio`), caixa "Pergunte qualquer coisa ao panda" embaixo
  (＋ anexo, 🎤, enviar). "✨ Destaques" (`destaques`/`htmlDestaques`, `ui.tkDest`) abre cartões deslizantes: saldo do mês + `compromissos()`
  (os mesmos dados de `cartaoCompromissos`, agora em lista de objetos + `htmlComp`); o botão do cartão (`data-tk-sai`) fecha e vai à tela.
- `extrato.js` — lê extratos do banco (OFX e CSV com Crédito/Débito) e sugere descrição/categoria
  (`Extrato.preparar`). Nunca grava direto: os itens vão para `ui.triagem` e a tela `vTriagem` (em
  `app.js`) exige "Confirmar" em cada um. O lançamento confirmado guarda `origem` (ex.: `ofx:FITID`)
  além de `banco`, `meio` (`debito`/`credito`) e `titular` (de quem é a conta), escolhidos na janela
  "De onde é este extrato?". O titular é texto livre, com sugestões dos já usados.
  Duplicados: mesmo `origem` fica fora da triagem (estado `duplicado`); mesma data+valor+tipo pede
  confirmação extra ao confirmar (`parecido`).
  Cada importação tem um `lote` (salvo no lançamento com `loteArquivo`/`loteEm`): "Cancelar importação"
  na triagem ou no histórico da aba Extratos (`vExtratos`) apaga todos os lançamentos daquele lote.
  A triagem fica salva para continuar de onde parou: com login, no Firestore (`triagens/atual`, uma
  triagem por vez, compartilhada entre aparelhos — `App.salvarTriagem`/`App.receberTriagem`); sem login
  ou se as regras recusarem, no aparelho (`apg-triagem`). "Voltar" pausa, e o aviso "Triagem em
  andamento" (Início/Finanças/Extratos) permite continuar ou descartar.
  "⚡ Triagem automática" (`modalTriagemAuto`/`planoTriagemAuto`): refaz descrição/categoria pelo histórico
  (`memoriaHistorico`: mesmo texto do banco → `bruto` salvo no lançamento; depois descrição e "chave" do
  estabelecimento, `chaveMov`) e confirma de uma vez; estornos são ignorados; valor já lançado, fatura e dados
  faltando ficam para revisar. Não mexe no que foi editado à mão (`catManual`/`descManual`).
  Detalhes nos cartões (triagem e revisão): `hora` (só se o OFX trouxer DTPOSTED/DTUSER com horário; o Inter
  não traz) e `Extrato.detalhes(bruto)`: CPF/CNPJ que aparecer no texto, raiz do CNPJ colada no nome (MEI) e
  banco do outro lado do Pix pelo código ISPB em "Cp :XXXXXXXX-" (tabela `ISPB`). O extrato do Inter não traz
  o CPF/CNPJ da outra parte.
  Dados do arquivo (`lerOFX`/`lerCSVBanco` devolvem `itens.meta`): agência, conta, saldo final (+data) e data/hora
  em que o extrato foi gerado; vão para `ui.triagem.meta` e para cada lançamento (`loteAgencia`, `loteConta`,
  `loteSaldo`, `loteSaldoData`, `loteGerado`). Por movimento: `operacao` (Pix, Débito, Boleto, Tarifa… —
  `Extrato.operacao`, também sugere categoria), `cidade` (compra no débito do Inter: NAME em colunas fixas
  22/13/3) e `saldoBanco` (coluna Saldo do Bradesco/Sicredi). Bradesco e Sicredi são reconhecidos pelo formato do CSV.
  Sicredi (CSV `Data;Descricao;CodTransacao;Identificador;Tipo;Valor;Saldo`, do mais novo para o mais antigo):
  descrição "TIPO - [CPF/CNPJ] NOME [- BR]"; `Identificador` vira a `origem` e dá o horário do Pix (ID E2E em UTC →
  Brasília), o banco de quem mandou o Pix recebido (`instituicao`) e o dia da compra no cartão (`dataCompra`).
  `seq` guarda a ordem real dos movimentos do arquivo (a Conta corrente usa para o saldo do dia bater).
  Conta corrente usa o último saldo informado pelo banco como referência (✓ bate / ⚠️ difere) e
  `outroLado()` liga "PIX ENVIADO" sem nome ao mesmo valor recebido em outra conta no mesmo dia.
  Saídas aparecem em vermelho (CSS em `.mov-val`), transferências entre contas em cinza. Não versionar extratos reais; os testes usam
  extratos de mentira.
- Planos: "📋 Colar plano" (`modalColarPlano`/`lerPlanoColado`) cria um plano a partir de um texto JSON
  (`{ plano: { tipo, nome, dataAlvo, dataFim, meta, itens[{desc,previsto,pago}], aportes[{valor,data,obs}], tarefas[], roteiro[], notas }, agendados[] }`);
  mesmo nome pergunta se substitui. Serve para montar planos fora do app e colar.
- `revisao.js` — duas telas internas abertas por Finanças: **Revisar categoria** (`vRevisao`, aba `revisao`):
  período + categoria → cartões estilo triagem para trocar categoria/descrição e confirmar ou pular; sugere
  pelo histórico sem contar a própria categoria (`memoriaHistorico(filtro)`), com "Aplicar sugestões".
  O seletor de categoria dessa tela usa a fonte `periodo`: mostra quantos lançamentos cada categoria tem
  entre o De/Até do formulário (com movimento primeiro; sem movimento apagadas).
  Texto: campo "Texto" no filtro (`casaBusca`: descrição, texto do banco, valor…) + "Em todas as categorias" (`r.todas`, sem sugestões);
  dentro da tela, `#rev-filtro` (`r.filtro`, `pendentesRev`) filtra os cartões e "⚡ Aplicar em todos os filtrados" (`cartaoLoteRev`,
  `revLote`, `r.lote`) aplica categoria + subcategoria (+ descrição opcional) em todos de uma vez (pula os de tipo incompatível).
  **Conta corrente** (`vContas`, aba `contas`): cada conta = banco + meio + titular (`chaveConta`), lista
  cada movimento (inclusive transferências) com o saldo depois dele; saldo começa em zero no 1º lançamento.
  **💵 Dinheiro em casa** (revisao.js): conta sem banco (`DINHEIRO` = banco "Dinheiro", meio `dinheiro`; `CHAVE_DINHEIRO`), sempre listada na
  Conta corrente, com "− Gasto em dinheiro", "🏧 Saque", "🏦 Depósito" (`modalSaque`: lado do dinheiro = TRANSF; `parNoBanco` passa o saque/
  depósito do banco para TRANSF) e "🧮 Contar o dinheiro" (`modalContarDinheiro`: ajuste TRANSF com a diferença). `confirmarItem` também
  vira TRANSF quando o saque/depósito do banco chega depois (`parNoDinheiro`, pelo texto do próprio movimento + valor ±3 dias).
  A janela de lançamento tem o campo **Conta** (`campoConta`/`aplicarConta`: sem conta, Dinheiro ou uma conta já usada). Bancos e cartões
  mostra "💵 Dinheiro em casa" (`saldoDinheiro`), fora do total dos bancos.
  **💳 Alelo** (vale; `ALELO` = banco "Alelo", meio `beneficio`, `CHAVE_ALELO`): tudo dele fica FORA dos totais do mês (`ehBeneficio` em
  `contaNoSaldo`, app.js) — só o saldo próprio na Conta corrente (`saldoAlelo`) e em Bancos e cartões. Botões: "− Gasto no Alelo", "💳 Recarga
  do mês" (`modalRecargaAlelo`: `recarga: true`, TRANSF, valor vem do último — fixo, mas pode mudar), "🧮 Conferir saldo" (`modalContarDinheiro(true)`)
  e "🔔 Lembrete todo dia 15" (`lembreteAleloTarefa`: tarefa mensal só lembrete, `t.alelo`). Do dia 15 (`DIA_ALELO`) até registrar a recarga do
  mês, aparece nos compromissos do Início (`lembreteAlelo`); no mês atual/seguintes sem recarga, a conta mostra "Recarga prevista" (`proximaRecargaAlelo`, só aviso).
  **Provisionada:** `provisionarAlelo` (via `agendarAlelo` em Início/Finanças/Conta corrente, 1x por dia, só com os dados já carregados) lança
  sozinha a recarga de cada mês cujo dia 15 já passou, com o último valor (`auto: true`, id fixo `alelo-rec-AAAA-MM` para dois aparelhos não
  duplicarem, até 12 meses para trás); fica "Conferir a recarga do Alelo" no Início até abrir `modalRecargaAlelo(l)` (corrige valor, `conferida`;
  0 = não caiu — apagar faz o app lançar de novo). Categoria/subcategoria da recarga: escolhidas na janela (padrão TRANSF sem sub) e copiadas
  da última recarga para as automáticas; "− Gasto no Alelo" vem com a categoria/sub do último gasto feito no Alelo.
- `agenda.js` — **Lançamentos futuros** (aba interna `agenda`, aberta por Finanças): `db.agendados` (coleção
  `agendados`), cada um uma regra (`inicio`, `repete`: nao/mensal/semanal/anual, `ate` opcional) com `feitos`
  por data (`pago` com `lancId` ou `pulado`). Ocorrências (`ocorrencias`/`vencidos`) NÃO entram no saldo; as
  vencidas aparecem em "🔔 para confirmar" (Início, Finanças, agenda). Confirmar cria o lançamento (com
  `agendaId`) ou, se já veio pelo extrato (`jaLancado`: mesmo valor/tipo, ±5 dias), só marca como pago.
  Finanças mostra "📅 A pagar/A receber" do mês. Coleções extras da nuvem (`EXTRAS`: categorias, agendados)
  caem para o aparelho se as regras recusarem (`App.semNuvem`).
- `calendario.js` — **Calendário** (aba `calendario`, botão "Agenda" na navegação): `db.tarefas` (coleção `tarefas`:
  titulo, data, hora, para[pessoaId], vistos{pessoaId: quando}, feito, criadoPor, alterada) e `db.pessoas` (coleção `pessoas`:
  nome, email do login). `eu()` = pessoa pelo e-mail do login (ou `apg-eu` sem login).
  Quem cria já conta como visto; "👀 Vi" (`calVi`) para os avisos. Aviso no Início (`avisoTarefas`).
  Avisos pelo **Telegram** (robô próprio do @BotFather; token só no Apps Script, `TELEGRAM_TOKEN`). Cada pessoa conecta
  pelo link `t.me/<robô>?start=<código>` (botões Conectar/Copiar link; `linkTg`). **O código é de uso único (40 hex, vale 30 min; o app pede outro depois de 20),
  entregue pela ponte só com login e só para quem ainda não está ligado** (`estadoTelegram` → `codigosPara`, propriedade `tgCodigos`; o app manda os ids das pessoas e a
  ponte esquece chats de quem não é pessoa): `/start` sem código válido é ignorado (resposta no máx. 1x/6h por chat e 20/h no total);
  ligação existente nunca é trocada por código: "Desconectar" (`calDesligarTg` → `estadoTelegram({ desligar })`, apaga também os
  códigos pendentes) antes de ligar outro chat. Antes,
  qualquer um no Telegram podia mandar `/start grupo` e roubar os avisos. A ponte lê `/start` com `getUpdates` (até 5 páginas de 100 por vez, para um robô lotado de mensagens não prender o `/start` da casa) e guarda
  o chat nas Propriedades do script (`tgChats`). Grupo do casal (recomendado): link `t.me/<robô>?startgroup=<código>` (só vale em
  grupo) → `tgChats._grupo`; aviso do banco e resumo da semana vão só ao grupo ou às pessoas cadastradas (`destinosCasa`); com grupo, cada tarefa e o resumo das 8h vão uma vez só para o grupo ("Para: Gustavo e Sara"). `estadoTg`/`carregarTg` (acao `telegram`) mostram quem está conectado.
  `avisarTarefas()` (chamado em `salvar()`) manda as tarefas abertas + pessoas para a ponte (`acao: 'tarefas'`; só quando
  muda, assinatura em `apg-avisos-env`). A ponte avisa na hora quem não viu e, com o relógio `instalarAvisos`/`avisosDeHora`,
  manda um resumo às 8h; não grava no Firebase. Tarefa editada (texto/dia/hora) zera os vistos e conta como nova.
  O WhatsApp (CallMeBot) foi testado e removido: o robô não respondia.
  Rotinas: `repete` (nao/diaria/semanal/mensal), `dias` (0=dom…6=sáb, semanal), `ate` (vazio = sem fim), `feitos`
  { data: { em, por } } por dia (marcações com mais de 1 ano são descartadas); hora obrigatória, `horaFim` opcional
  e `mais` [{hora, horaFim}] para vários períodos no dia; `soLembrete` = não precisa marcar como feito.
  Funções: `ocorreEm`, `ocorrenciasCal(de, ate)` (não confundir com `ocorrencias` da agenda.js), `feitoNo`,
  `proximaData`, `horarioTxt`. Exemplos prontos no formulário (remédio, plantas, trabalho).
  A ponte (relógio de 5 em 5 min, `lembrarNaHora`) lembra no começo de cada período e, sem "feito", no fim.
  Pessoas e Telegram ficam na aba Configurações (antiga "Dados"; `vDados`, `cartaoPessoas`).
- `ml.js` — **🧠 Modelos de categoria** (aprendizado de máquina no navegador, sem bibliotecas; objeto `ML`).
  Atributos esparsos (`ML.atributos`: palavras/pares do texto do banco e da descrição, tipo, operação, banco, meio,
  titular, faixa de valor, valor exato, dia da semana/parte do mês). Modelos: regressão logística multinomial (SGD + L2)
  e Random Forest (Gini sobre atributos binários, bootstrap). Linha de base = `memoriaHistorico` (regra atual).
  `ML.avaliar()`: validação cruzada em 5 partes (como no TCC do Gustavo): acerto geral, em "estabelecimentos novos"
  (a regra não sabe), top-3 e o limiar de confiança que mantém ≥ 80% de acerto; escolhe logística ou RF pelo acerto
  em novos; salva em `apg-ml-aval`. `ML.sugerir(x)`: só quando a regra não sabe e a confiança passa do limiar; o
  modelo final treina em segundo plano e refaz quando os lançamentos mudam. Usado na triagem (`dicaModelo`, botão
  "Usar") e na triagem automática. Cartão `cartaoModelos()` em Configurações. Próximo passo combinado: previsão de
  saldo (linha de base + faixa P10–P90; RF só com ~12 meses de dados).
- `cotacoes.js` — **🧮 Cotações** (aba interna `cotacoes`, cartão em Planos ao lado de Cidades): `db.cotacoes` (coleção
  `cotacoes`, em `EXTRAS`): { nome, modelo, planoId, itemId, componentes[] (somados no total), campos[] (texto),
  fornecedores[{ nome, status (contatar/pedido/recebido/fechado/descartado — `STATUS_COT`), contato, valores{}, dados{},
  nota 0–5, obs }] }. Modelos prontos (`MODELOS_COT`: geral, foto e vídeo, fotografia, vídeo, foto + vídeo, buffet, carro, reforma, viagem). Tela com
  resumo (menor total, média, com orçamento, fechado), comparativo (menor destacado, "+R$" acima do menor) e cartões
  por fornecedor com filtro por status; contato vira link (WhatsApp/Instagram/site). Fechar (`aoFechar`) oferece levar o
  total ao "previsto" do item do plano ligado; o plano lista as cotações dele. "📋 Colar cotação" (`lerCotacaoColada`)
  cria a partir de JSON `{ cotacao: { nome, modelo, plano, item, componentes, campos, fornecedores[...] } }`.
  Aceita também `{ cotacoes: [...] }` (várias). "📤 Exportar" (uma ou todas; `modalExportar`): copiar/compartilhar texto
  em Markdown (`textoCotacao`, opção de pedido para IA no começo), planilha .csv com ; e BOM (`csvCotacoes`) e .json no
  formato do "Colar cotação" (`jsonCotacoes`).
- `ia.js` — **✨ Preencher com IA** (Google Gemini pela ponte do Apps Script, `acao: 'ia'`; chave em `GEMINI_KEY` no
  `Codigo.gs`, modelos `GEMINI_MODELOS` com "latest" + reservas fixas `gemini-2.5-flash(-lite)`; troca para o próximo se der limite ou 5xx, 404 = pula, e com só 5xx dá mais uma volta após 2 s — `erroIA` explica 429/5xx em português). `modalIA(alvo)`: texto, 🎤 (Web
  Speech, quando existe) e foto/PDF (`prepararArquivo`: foto reduzida a 1600 px JPEG; PDF até 7 MB). `instrucaoIA` monta o
  pedido (hoje, categorias, pessoas e quem escreve, componentes/campos da cotação) e a IA devolve JSON; `montarFilaIA`
  valida (categoria do histórico `memoriaHistorico` primeiro, depois a da IA, senão "Outros"; pessoas pelo primeiro nome)
  e `abrirFilaIA` abre `modalLanc`/`modalTarefa`/`modalFornecedor` com o 3º parâmetro `pre` (preenchido), uma janela
  por item ("✨ 1 de 3"); salvar chama `pre._ia.depois()` para abrir a próxima. Nada é salvo sem o usuário confirmar.
  Alvos: `auto` (faixa do Início: lançamentos e tarefas), `lancamento` (Finanças), `tarefa` (Agenda),
  `fornecedor:<id>` (tela da cotação). Só aparece com login e ponte configurada (`iaPronta`).
- `pluggy.js` — **🏦 Bancos (Pluggy / Open Finance, conector MeuPluggy, uso pessoal grátis; só leitura)**. A ponte (`acao: 'pluggy'`;
  `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET`/`PLUGGY_ITENS` no `Codigo.gs`; os Item IDs são o campo `itemId` da conexão MeuPluggy criada
  no Demo do dashboard, um por banco — não os IDs de meu.pluggy.ai nem os `id` das contas) faz `POST /auth` → apiKey (cache 1 h,
  header `X-API-KEY`), `GET /items/{id}`, `/accounts?itemId=`, `/bills?accountId=` (faturas), `/investments?itemId=` e
  `/v2/transactions?accountId=&dateFrom=&dateTo=` (cursor `next`/`after`). Listar itens sem o ID é só de plano pago.
  `tipo: 'contas'` → itens, contas (saldo, `investidoAuto`, `reservas` = caixinhas, `credito` {limite, disponivel, vencimento, minimo},
  `faturas`), investimentos e `novas`; `tipo: 'transacoes'` (com `marcar: true` quando vai até hoje: a ponte grava `pluggyVisto[conta]`).
  Não dá para pedir atualização pela API: `PATCH /items/{id}` num item MeuPluggy responde 400 "MeuPluggy item cant be updated"
  (testado em dez/2026) — em Configurações há só o atalho "↗ Abrir o Meu Pluggy" (meu.pluggy.ai/connections).
  O Meu Pluggy atualiza os bancos 1x por dia: o app mostra "Banco atualizado pela Pluggy em…" (`bancoAtualizadoEm`, menor `lastUpdatedAt`
  dos itens) e quantas transações estão pendentes (`apg-pluggy-auto.pendentes`; PENDING nunca é lançado); a lista delas
  (`listaPend`, até 50, da última importação) aparece em "⏳ Pendentes no banco" no cartão Bancos e cartões (`blocoPendentes`), só para conferir.
  Aviso diário (`pluggyDiario`, chamado pelo relógio `avisosDeHora`, às 9h = `HORA_BANCO`; teste: `testarAvisoBanco`): conta transações
  novas desde `pluggyVisto` (`createdAtFrom`) → `pluggyNovas`, fatura vencendo em até 3 dias e limite ≥ 80% (1x/mês), manda no Telegram.
  App: `cacheBancos` (`apg-pluggy-cache`, refaz a cada 30 min ou no 🔄, `carregarBancos`); `cartaoBancos()` no Início (saldo real,
  caixinhas, investimentos, cartões com fatura/limite e "📅 Agendar o pagamento da fatura" → `modalAgenda(null, pre)` com `pluggyConta`,
  faixa de transações novas → "Importar agora"; fica em Finanças, coluna da direita).
  **Importação automática, sem triagem** (`importarDoBanco`/`agendarImportacao`, chamada por `vInicio`/`vFinancas`): 1x por dia por aparelho
  (`apg-pluggy-auto` = { dia, n, ligados, pulados, em, erro, desligado }) e no botão "🔄 Atualizar do banco" (`botaoPluggy`). Para cada conta,
  `transacoesDaConta` (desde `ate` − 5 dias, ou 30 dias; **cartão sempre os últimos 60 dias** — `FOLGA_CARTAO`: as compras do cartão Inter chegam ao Open Finance com atraso e com a data da compra, e com 5 dias ficavam de fora) → `Extrato.preparar` → categoria/descrição por `memoriaHistorico` + `ML.sugerir` →
  `confirmarItem(i, t)` direto (um lote "Banco (automático) · data"; "Cancelar importação" em Extratos desfaz). Sem duplicar: mesma `origem`
  fica de fora; lançamento à mão (sem origem) com mesmo valor/tipo ±1 dia só recebe a origem do banco (`ligados`); vindo de arquivo
  (OFX/CSV) com mesmo valor/tipo ±1 dia é pulado. Pagamento de fatura (`ehPagamentoFatura`: aviso de fatura do `preparar` ou texto)
  vira `TRANSF` quando há cartão conectado — as compras já entram uma a uma, senão o saldo contaria duas vezes. Configurações → "🏦 Banco (Pluggy)" (`cartaoConfigBanco`): liga/desliga e banco/titular
  de cada conta (`apg-pluggy`, por aparelho; sem nada, adivinha pelo nome da conta e pelo dono).
  **🧹 Apagar e recomeçar pelo banco** (`modalRecomecar`/`recomecarPeloBanco`, em Configurações): baixa backup, apaga os lançamentos dos
  contas conectadas (`daContaConectada`: id da conta na Pluggy, ou mesmo banco + meio + titular — conta do mesmo banco fora da Pluggy fica) ou todos, zera o `ate` das contas e chama `importarDoBanco(true, { de, antigos, sugerir })`: o mesmo
  movimento (mesma origem, ou mesmo valor/tipo ±2 dias) volta com a descrição/categoria antigas; `sugerir` = memória feita antes de apagar.
  `itemDaPluggy`: `origem: 'pluggy:<id>'`, DEBIT/CREDIT, dia/hora em Brasília (meia-noite UTC = data sem hora), memo no formato do Inter
  ("Pix: Fulano"/loja), CPF/CNPJ no `bruto`, `saldoBanco` em BANK, `parcela`/`parcelas` ("(2/10)" na descrição), `catBanco` (categoria da
  Pluggy, mapeada em `CAT_PLUGGY` quando ficou "Outros") e `cnae` — os dois também viram atributos do `ML`. Pendentes ficam de fora.
  `cartaoParcelas()` (Finanças): parcelas futuras das compras parceladas lançadas (`parcelasFuturas`). Planos: `p.fonteBanco` liga o
  guardado a uma caixinha/investimento/conta (`blocoBancoPlano`, "Ajustar guardado" cria um aporte com a diferença).
  Referência da API: pacote npm `pluggy-sdk` e o README de github.com/pluggyai/meu-pluggy (docs.pluggy.ai não abre da sessão na nuvem).
- `agenda.js` também sugere **contas que se repetem** (`sugestoesRecorrentes`/`cartaoRecorrentes`: 1x por mês, valor ±15%, ≥ 3 dos últimos
  6 meses, ainda ativas, não agendadas; "✕" guarda em `apg-recorrentes-ign`).
- `compras.js` — **🛒 Lista de compras** (aba interna `compras`, segunda aba da Agenda: `abasAgenda` "📅 Calendário | 🛒 Compras";
  também em Mais e nos compromissos do Início). `db.compras` (coleção `compras`, em `EXTRAS`, cópia `apg-compras`): **um documento por
  produto**, guardado para sempre: { nome, secao, qtd, naLista, compras: [dias em que foi comprado, até 60] }. Adicionar vários de uma vez
  ("2 leite, pão, banana x6" → `lerItensCompra`; seção do mercado adivinhada por `SECOES`); marcar (`data-c="compraFeita"`) tira da lista
  e registra o dia (desfazer no mesmo dia). Sugestões sem IA (`sugestoesCompras`/`ritmoProduto`): intervalo médio entre as compras de cada
  produto; aparece quando a próxima "vence" em até 2 dias. Mostra o gasto médio semanal na categoria Mercado (8 semanas). O chat aceita
  `"compras": [...]` ("coloca leite e pão na lista") → proposta "🛒 Lista de compras".
  **🧾 Ler nota** (Gemini, 1 pedido por nota; `lerNota`/`instrucaoNota`/`modalNota`): foto/PDF do cupom → itens com nome simples (a IA
  recebe os nomes já usados para casar) → conferir → cada produto ganha `precos` [{ data, valor unitário, loja }] (30 últimos) e a compra do
  dia. A lista mostra o último preço; "🏷️ Preços na última nota" (`cartaoPrecos`/`variacaoPreco`) mostra o que subiu/desceu ≥ 5%.
- `previsao.js` — sem IA: **📈 previsão do fim do mês** (`previsaoMes`/`cartaoPrevisao`, no topo da coluna direita de Finanças e chip no Início):
  saldo do mês até hoje + agendados pendentes do mês − parcelas que ainda caem − **gastos de rotina que ainda faltam**: rotina = categorias
  que aparecem em TODOS os últimos meses completos com dados (até 6, mínimo 3); para cada uma, valor típico do mês (mediana) − o que já foi
  gasto nela neste mês (conta e cartão), nunca negativo. Fora: fixos, agendados, parcelas, fatura. Cada linha da previsão abre o detalhe
  (`modalPrevisao`); na rotina dá para desmarcar categorias (`apg-prev-fora`, por aparelho, padrão "Investimentos") e marcar gastos fora da
  rotina (`foraPrevisao: true` no lançamento; os marcados continuam listados para desmarcar) — `mudouPrevisao` no "change" geral. **Meta mensal dos planos** (`metaDoMes`/`linhaMetaDoMes`): o que
  faltava no começo do mês ÷ meses até a data; aparece no cartão/tela do plano e nos compromissos do Início ("Guardar R$ X para…").
  **Resumo da semana** (`resumoSemana`): vai em `pacoteAvisos().semana` para a ponte; no domingo às 19h (`HORA_SEMANA`, `resumoDaSemana`,
  teste `testarResumoSemana`) o Telegram recebe total da semana × média das 4 anteriores, categorias, maiores gastos, previsão e planos
  (só se o app foi aberto nos últimos 3 dias).
- `arrumar.js` — **🧹 Arrumar dados** (aba interna `arrumar`, em Mais; `achadosArrumar`/`vArrumar`): corrige com 1 toque (confirmando antes)
  o que conta duas vezes: pagamento de fatura com cartão lançado (`ehFaturaLanc`: saída "pagamento fatura" na conta, "pagamento on line/
  recebido" no cartão) e Pix no Crédito do Inter (`ehCreditoPixNoCredito` + `pixDaContaDoCredito`: o Pix da conta e o "Crédito liberado"
  se anulam; o gasto é o "Pix cred…" do cartão) → `TRANSF`; banco com o tipo no nome ("Inter Debito" → "Inter", também na memória da
  Pluggy); possíveis duplicados (mesma conta/tipo/valor/dia/`chaveMov`; "Não é duplicado" em `apg-dup-ign`); categorias com o mesmo
  nome escrito diferente (juntar). As regras de fatura e Pix no Crédito também rodam na importação automática (`importarDoBanco`).
- `grupos.js` — **🗂️ Categoria › Subcategoria + classificação (essencial/fútil)**: 3 campos. O lançamento guarda `categoria` e
  `subcategoria` (**obrigatória**, menos em `TRANSF`: `subObrigatoria`/`subValida`); o cadastro da categoria guarda `subs: [{nome, natureza}]`
  e a `natureza` dela (`NATUREZA`: essencial/futil; a da sub vale mais que a da categoria). O sistema NÃO cria categorias sozinho.
  `campoSub(attrs, cat, valor, _, {filtro})` = <select> SÓ com as subs cadastradas + "＋ Cadastrar nova…" (`NOVA_SUB`; listener em captura
  pergunta o nome, `garantirCadastro` + `registrarSub`); com `filtro`: "Todas"/"(sem)". Salvar sem sub válida é barrado em lançamento,
  triagem (`triConfirmar`; a automática manda para revisar "Sem subcategoria"), revisão (`aplicarRevisao`), lançamentos futuros e chat
  (abre a janela). A importação automática do banco não pergunta: o que ficar sem sub aparece em `lancsSemSub` → linha no Início e
  "Sem subcategoria" no Arrumar dados (revisão por categoria com filtro "(sem)" = sem sub cadastrada). Testes antigos usam
  `window.TESTE_SEM_SUB` para desligar a obrigação. Helpers: `infoCat`, `subsDe`, `naturezaDe(cat, sub)`, `naturezaLanc`, `seloNatureza`,
  `nomeCatSub(l)` ("Cat › Sub"), `subPeloHistorico(l)` (sub cadastrada mais usada no mesmo estabelecimento/categoria; senão o nome da sub no texto).
  Subcategoria em todas as telas: lançamento, triagem (`subManual`), triagem automática, revisão (filtro e cartão), lançamentos futuros
  (`a.subcategoria` passa para o lançamento), extrato e busca, chat/IA (o resumo lista as subs), importação da Pluggy, planilha CSV
  (colunas Subcategoria e Classificação). `memoriaHistorico` devolve também a subcategoria; o `ML` continua só na categoria.
  "🗂️ Organizar" (`modalOrganizar(opc)`, na tela Categorias, em Finanças e no Arrumar dados): tabela Hoje | Categoria | Subcategoria |
  Classificação para LIMPAR categorias. A Categoria é um <select> só com as que JÁ EXISTEM (`catsExistentes`: cadastradas de despesa + usadas
  sem cadastro + Outros) — a tabela nunca cria categoria nova; a usada sem cadastro ganha cadastro ao salvar. Sugestão (`sugestaoOrganizar`,
  `FAMILIAS_CAT` com nomes de principal em ordem de preferência + `SUGESTAO_NATUREZA`): a primeira principal da família que existir recebe as
  outras como sub (ex.: Mercado → Alimentação › Mercado; "Alimentação - Delivery" → Alimentação › Delivery); sem principal, fica. Não deixa
  uma categoria receber outras e sair ao mesmo tempo. `aplicarOrganizar` muda lançamentos/agendados/triagem e tira as antigas da lista.
  Arrumar dados (`cartaoArrumarCats`): `mudancasSugeridas` → "Revisar na tabela" (`organizarSugestao`), `catsSemUso` (cadastradas sem
  lançamento/agendado → apagar) e `subsPeloHistorico` (sub pelo mesmo estabelecimento ou nome da sub no texto → "Preencher").
  Finanças: `cartaoParaOnde` soma por categoria (abre as subs) e mostra a barra essencial × fútil.
- `roteiro.js` — **🗺️ Roteiro e 💸 gasto real dos planos** (aparece em planos de viagem ou que já têm roteiro). `p.roteiro` [{ id, data, hora,
  titulo, detalhe, feito, tarefaId }] + `p.diasRoteiro` { data: nome do dia }: checklist por dia (`cartaoRoteiro`, `modalRoteiro`), "próximo"
  = primeiro item de hoje não feito; no Início, `linhasRoteiroHoje` nos compromissos. "📅 Pôr na Agenda" (`modalAgendaRoteiro`; também
  oferecido ao colar um plano com roteiro) cria tarefas do Calendário (só lembrete por padrão) com `t.roteiro = { plano, item }`; marcar
  feito num lado marca no outro (`mudouRoteiro`/`roteiroDaTarefa`); editar/excluir o item muda/tira a tarefa. Gasto real (`gastoReal`,
  `cartaoGastoReal`, `modalGastoPlano`): despesas fora de TRANSF entre `p.dataAlvo` (ida) e `p.dataFim` (volta; senão as datas do roteiro),
  − `p.gastoFora` + `p.gastoMais` (pagos em outras datas, pela busca), × previsto dos custos. "Colar plano" aceita `dataFim` e `roteiro`
  (lista `[{data,hora,titulo,detalhe}]` ou por dia `[{data,titulo,itens:[{hora,titulo,detalhe}]}]`, `lerRoteiroColado`).
- `cidades.js` + `planilha-config.js` — tela "Cidades de SC" (aba interna `cidades`, entrada pelo cartão em
  Planos), espelho da planilha do Google "Cidades_SC_visitadas" (aba Cidades). A planilha é a fonte: o app
  fala com ela por uma ponte em Apps Script (`apps-script/Codigo.gs`, publicada como App da Web; a URL vai em
  `planilha-config.js`), mandando o ID token do Firebase (`App.idToken()`), que a ponte confere no Identity
  Toolkit + lista de e-mails. Alterações vão para a fila `Cid.pend` (localStorage `apg-cidades-pend`) e são
  enviadas na hora; a lista fica em cache (`apg-cidades`). Busca novidades ao abrir a tela e a cada 1 min.
  Falhou: faixa de aviso na tela (`faixaSincronizacao`) e, se houver fila, também em Início/Planos
  (`avisoCidadesGlobal`). O teste simula a ponte.
  Mapa estilo "Maps": Leaflet 1.9.4 (cópia fixa em `vendor/leaflet/`, com SRI, carregado só nessa tela) + mapa base do OpenStreetMap
  (sem chave; no tema escuro as imagens são escurecidas por CSS — o CARTO passou a exigir chave); criado uma vez e reaproveitado entre redesenhos (`montarMapaCidades`).
  Sem internet para o mapa, cai no mapa simples de pontos (`mapaCidades`).
- `nuvem.js` — login e sincronização. `App.sincronizar(db)` envia só o que mudou; os
  `onSnapshot` chamam `App.receber()`.
- `firebase-config.js` — configuração pública do Firebase (não é segredo).
- **Segurança** (auditoria dez/2026, Cloudflare security-audit-skill + /security-review): `_headers` tem CSP (`script-src` só 'self' +
  apis.google — sem unpkg —, `frame-ancestors 'none'`) e `X-Frame-Options: DENY` — o teste aplica a mesma CSP e falha se algo
  for bloqueado; ao adicionar script de outro endereço, inclua-o na CSP. Nada de `onclick=`/script embutido. Texto de fora (banco,
  planilha, IA) sempre por `esc()`, inclusive em `bindTooltip`/`hora`. Planilha .csv passa por `semFormula` e `csvCampo` (o pedaço depois de
  uma vírgula também, para quem abre com vírgula como separador). **Limpeza do aparelho** (`limparAparelho` em nuvem.js): em
  TODA saída — "Sair", login revogado (onAuthStateChanged(null) sem "Sair"), regras recusando (permission-denied) ou outra conta
  entrando — apaga todo `apg-*` (menos `apg-panda`/`apg-oculto`) e o cache do Firebase (`terminate` + `clearIndexedDbPersistence`)
  e recarrega (as outras abas abertas fazem o mesmo ao perceber a saída; enquanto `App.saindo`, chat, banco e cidades não gravam no aparelho); a mensagem de recusa passa pelo `sessionStorage` (`apg-msg-login`). `apg-verificado` = e-mail que o servidor já
  aceitou neste aparelho: o cache (snapshot `fromCache`) só é usado para ela; para outra conta, espera o servidor
  (`includeMetadataChanges` até verificar). "Sair" avisa se há dados só no aparelho (fila de cidades, coleções sem regra).
  Fila de cidades tem dono (`apg-cidades-pend` = `{ dono, itens }`; de outra conta, pergunta antes de enviar).
  A ponte (`conferirLogin`) olha o login antes de gastar UrlFetch (`previaLogin`: projeto `FIREBASE_PROJETO`, validade, e-mail) e
  para após 60 recusas/hora — a vaga é reservada sob trava ANTES do UrlFetch (pedidos simultâneos não passam) e devolvida se
  o login for aceito; quem já entrou antes (uid em `uidsVerificados`, guardado após o Firebase aceitar) tem limite próprio (30/h),
  então logins falsos de estranhos não trancam a casa; Firebase fora do ar/sem cota (429/5xx) devolve a vaga de quem já entrou. Apagar custo/aporte/tarefa do plano pede confirmação.
  **Firebase em `vendor/firebase/`** (cópia fixa do 10.12.2, ver LEIA-ME de lá; o teste simula essa pasta). **Uma lista de acesso só**:
  a ponte confere o login lendo `acesso/permitidos` no Firestore com o token da pessoa (as regras deixam quem está na lista ler) —
  não existe mais `EMAILS_PERMITIDOS`. **Faxina na entrada** (`limpo`/`limparColecao`/`limparDb`/`limparTriagem` em app.js): nuvem,
  backup, aparelho e triagem passam por ela — id fora de `[\w-]` descarta o registro, data/hora fora do formato viram '', valores
  viram número, `__proto__` some; data/hora que não é texto vira '' (inclusive `saldoData`/`geradoEm` da triagem) e id que não é texto some; listas que as telas percorrem
  (`LISTAS_COL`: itens/aportes/tarefas do plano, componentes/campos/fornecedores da cotação, compras do produto, avisos da triagem) viram `[]` se faltarem.
  `render()` tem `try/catch`: se uma tela quebrar por causa de um dado, mostra "⚠️ Esta tela não abriu" com volta ao Início em vez de ficar em branco. Filas guardadas só no aparelho levam o dono (`apg-dono`): de outra conta, pergunta antes de enviar.
  Planilha de cidades: a ponte grava com `semFormula`. Cartão de tarefa proposta pelo chat mostra todos os campos (`detalhesTarefaProposta`).
  **Importação automática não deixa texto de terceiros decidir transferência**: fatura só pela regra estrita (`ehFaturaLanc`, sem os
  avisos do `preparar`; no cartão só "pagamento recebido/on line/efetuado/da fatura"); Pix no Crédito só pelo texto do próprio banco sem
  pagador (`pixCredBanco`, cada crédito anula um Pix só, mesma conta, nunca `catManual`); `entreCasa` só em Pix/TED/DOC/transf. e com o
  nome no campo da outra parte; histórico ignora texto genérico (`textoGenerico`: "PIX ENVIADO"…) e o `ML` nunca sugere transferência.
  **Auditoria 2 (dez/2026):** `fmtData` só mostra data de verdade (AAAA-MM-DD/AAAA-MM; o resto vira ''), e a faxina valida as datas da lista
  `compras` do produto e os valores de `vistos` das tarefas. Em `limpo`, id/data/hora e campos de lista fixa (`CAMPOS_PALAVRA`: tipo, meio,
  repete, status, natureza, modelo, estado) nunca aceitam lista/objeto, e os de lista fixa só aceitam uma palavra simples.
  `CAMPOS_ID` (id, lote) + chaves terminadas em "Id" só aceitam `ID_OK`. Importação do banco: um movimento com problema é pulado e vira aviso
  (não trava a conta); a ponte busca até 25 páginas por chamada e devolve `depois` (cursor) quando há mais — o app pede o resto (até 20 vezes)
  e só então avança o `ate`; a ponte só marca `pluggyVisto` quando a busca termina. `ACENTOS` do extrato é um `Map` (texto com "constructor"/"__proto__" travava a
  importação). OFX: só vale `<STMTTRN>` sem texto de movimento antes na mesma linha, e o saldo é o ÚLTIMO `<LEDGERBAL>` (o banco deveria escapar
  "<", mas não dá para conferir). Importação do banco: "mesma conta" também compara titular e `contaPluggy`; "Apagar e recomeçar" fica
  desligado enquanto importa, só apaga depois de falar com o banco e devolve os antigos se a importação falhar.
- `qol.js` — **qualidade de vida** (sem IA e sem chamadas extras ao banco; carregado antes do app.js):
  **Conferir a fatura** (`conferenciasFatura(c)`: total da fatura da Pluggy × compras do cartão no app entre o fechamento anterior e o dela,
  `contaPluggy`, sem TRANSF, estornos descontam; `linhaConfereFatura` no cartão de Bancos e cartões e no topo da Conta corrente do cartão;
  diferença ≥ R$ 1 vira compromisso; "Está certo assim" em `apg-fatura-ok`). **Assinaturas** (`assinaturas()`: mesma `chaveMov(desc)` em ≥ 3 dos
  últimos 6 meses, ~1 por mês, ativa nos últimos 45 dias, sem parcelas; `modalAssinaturas`; aumento > 2% → compromisso até ver, `apg-assin-ok`).
  **Ponte desatualizada** (`registrarVersaoPonte` em `chamarPonte`; toda resposta da ponte traz `versaoPonte`; `PONTE_ESPERADA` = `VERSAO_PONTE`
  do Codigo.gs — suba os dois juntos; `modalPonte` com o passo a passo). **Desfazer** (`fotoDesfazer`/`conferirDesfazer` no clique `data-a` e no
  envio de janela: apagou algum lançamento ou mudou/criou 2+ → faixa `#desfazer` por 10 s; restaura lançamentos, categorias e agendados;
  `ACOES_SEM_FOTO` = navegação). **Subcategorias em sequência** (`preencherSubs`: janela por lançamento de `lancsSemSub`, sugestão
  `subPeloHistorico`, "Pular" = `pularSubs`; o compromisso "sem subcategoria" abre ela). **Regras fixas** (`regras: [{texto, sub}]` no cadastro da
  categoria de destino — `cadastroDe(nome)` cria a cópia editável da padrão; `regraPara(i)` roda antes de tudo em `memoriaHistorico`; `modalRegras`
  com "aplicar nos que já existem", menos `catManual`). **Limites** (`limite` no cadastro; `cartaoLimites` em Finanças, `modalLimites` com a
  média de 3 meses; ≥ 80% vira compromisso). `salvarCategoria` preserva `limite`/`regras`. **Backup semanal no Drive** (`backupDrive`: 1x por
  semana ISO — `apg-backup-drive` —, só nuvem e ponte ≥ 2; ponte `acao: 'backup'` → pasta "Meu Controle - backups", 1 arquivo por semana, 8
  mais novos; `cartaoBackupDrive` em Configurações). **Atalhos** (N gasto, R receita, / busca, ←/→ mês, ? ajuda; fora de campos e janelas).
  **Arrastar no extrato** (`.movs .mov`: esquerda apaga com Desfazer, direita edita). **O que mudou** (`oQueMudou`, Início do computador:
  `apg-visita`, lançamentos do banco desde a última visita, pendentes, aumentos, fatura, limites). **Conta corrente do cartão** (`heroCartao`:
  compras do mês, fatura atual e conferência em vez de "saldo"; linhas sem saldo corrido). No chat: "🔄 Tentar de novo" (`Chat.repetir`, só na
  memória) e ＋ no topo do Início do celular (`novoGasto`).
  **Ponte v2:** chaves coladas uma vez ficam nas Propriedades do script (`chaveGuardada`: `chave_<NOME>`); código novo com COLE_AQUI usa as
  guardadas — atualizar a ponte passa a ser colar o arquivo inteiro. `autorizarDrive()` libera o Drive (rodar 1x no editor).
  Teste só de uma parte: `SO=qualidadeDeVida node tests/smoke.js`.
- `sw.js`, `manifest.webmanifest`, `icons/` — instalação como app e uso offline.
  Ao mudar a lista de arquivos do app, atualize `ARQUIVOS` e a versão do `CACHE` em `sw.js`.
- `tests/smoke.js` — teste no navegador (Playwright) dos modos local e nuvem (Firebase simulado).
- `.github/workflows/verificar.yml` — roda sintaxe + teste a cada commit.

## Regras de trabalho

- **Limites gratuitos (o Gustavo pediu para sempre cuidar disso):** tudo aqui roda em planos grátis. Antes de criar algo que chama
  serviço externo, pense em quantas chamadas por dia vai gerar e prefira cache/1x por dia. Nunca chamar a IA sem ação do usuário.
  - **Gemini (AI Studio, grátis):** limite por projeto, por minuto e por dia (números no AI Studio; o Google não publica fixos).
    Cada mensagem do chat ou "Com IA" = 1 pedido. Manter o resumo enviado pequeno. Sem cobrança ativada → passar do limite só recusa.
  - **Pluggy (MeuPluggy, uso pessoal):** grátis só para ler os próprios dados; recursos pagos (ex.: listar itens) não existem aqui.
    Cache de 30 min no app, aviso diário 1x/dia, importação automática 1x/dia por aparelho.
  - **Apps Script (conta Google comum):** cotas diárias de UrlFetch (~20 mil) e de tempo de gatilhos (~90 min/dia); o relógio
    roda de 5 em 5 min, então o que ele faz precisa ser leve e o que é diário precisa conferir a hora/data antes.
  - **Firebase (plano Spark):** ~50 mil leituras e ~20 mil gravações por dia no Firestore. Evitar gravações em laço e
    `onSnapshot` desnecessários; o app já sincroniza só o que mudou.
  - **Cloudflare Workers (grátis):** ~100 mil pedidos/dia; o site é só arquivo estático.
  - Telegram: grátis, mas não mandar mensagens repetidas (os avisos já guardam o que foi enviado).
  Confira os números atuais nas páginas oficiais quando for planejar algo grande.

- Rode `node tests/smoke.js` antes de cada commit (precisa de `playwright` instalado).
- Commits em português, direto na `main` (o site atualiza em ~1 minuto).
- Manter sem dependências e sem etapa de build.
- O Gustavo não é programador experiente: explique os passos de configuração de forma simples.
- Guia de configuração (Firebase, Cloudflare): `CONFIGURAR.md`.
- MCP para o Claude organizar os registros: **adiado pelo Gustavo** (dez/2026) — só o plano em `PLANO-MCP.md`; não retomar
  nem sugerir sem ele pedir.
- Arquivo novo que não deve ir para o site? Adicione no `.assetsignore`.
