# Como configurar (uma vez só)

Resultado: repositório **privado**, site no ar, e só os e-mails Google que você autorizar conseguem
entrar e ver os dados. Tudo gratuito, sem cartão de crédito.

## 1. Firebase — login e banco de dados

1. Acesse https://console.firebase.google.com e clique em **Criar um projeto** (pode desativar o Google Analytics).
2. **Login com Google:** menu **Criação → Authentication → Vamos começar → Google → Ativar → Salvar**.
3. **Banco de dados:** menu **Criação → Firestore Database → Criar banco de dados** → local `southamerica-east1 (São Paulo)` → **modo de produção**.
4. **Regras:** na aba **Regras** do Firestore, apague o que estiver lá, cole o conteúdo do arquivo
   [`firestore.rules`](firestore.rules) e clique em **Publicar**.
5. **Lista de e-mails autorizados:** na aba **Dados** do Firestore:
   - **Iniciar coleção** → ID da coleção: `acesso`
   - ID do documento: `permitidos`
   - Campo: `emails` · Tipo: `array` · adicione um valor `string` para cada e-mail (em minúsculas),
     por exemplo o seu Gmail e o da sua namorada.
   - Para liberar ou remover alguém no futuro, é só editar esse campo.
6. **Configuração do app:** engrenagem ⚙️ → **Configurações do projeto → Seus apps → ícone `</>` (Web)** →
   dê um apelido e registre. Copie o bloco `firebaseConfig = { ... }` e cole em
   [`firebase-config.js`](firebase-config.js) (ou envie para o Claude preencher).

## 2. Cloudflare — colocar o site no ar a partir do repositório privado

1. Crie a conta em https://dash.cloudflare.com/sign-up (grátis, sem cartão).
2. **Workers & Pages → Create → Import a repository → GitHub**, autorize o Cloudflare só no
   repositório `APP_PRIVADO_GUSTAVO` e escolha o nome `appgustavo`.
3. Deixe o comando de publicação como `npx wrangler deploy` (sem build). A configuração fica no
   [`wrangler.jsonc`](wrangler.jsonc); o [`.assetsignore`](.assetsignore) tira do site os arquivos internos.
4. Em **Domains**, ligue o endereço **workers.dev** (Production) e deixe o Preview desligado.
   Endereço atual: **https://appgustavo.gustavo13bor.workers.dev**
5. A cada commit na `main`, o Cloudflare publica sozinho (plano grátis: centenas de publicações por mês).

## 3. Autorizar o endereço do site no Firebase

No Firebase: **Authentication → Configurações → Domínios autorizados → Adicionar domínio** e coloque o
endereço do site, sem `https://` (hoje: `appgustavo.gustavo13bor.workers.dev`). Sem isso o login com
Google é bloqueado.

**Tire da lista os endereços antigos.** Na mesma tela, apague (ícone de lixeira) qualquer endereço de onde o app
**não** é mais publicado — por exemplo um `….netlify.app` ou um `….github.io` da época antes do Cloudflare. Deixe só:
`localhost`, os dois do próprio Firebase (`projetogustavoapp-88b20.firebaseapp.com` e `projetogustavoapp-88b20.web.app`)
e o endereço atual do Cloudflare. Por quê: o Firebase entrega o login a qualquer site dessa lista. Se um endereço antigo
for abandonado e alguém registrar o mesmo nome, esse site poderia pegar o login de vocês.
Faça isso **antes** de apagar um site antigo no Netlify (apagar libera o nome para outra pessoa).
No Netlify, se o site antigo ainda existir: **Site configuration → Build & deploy → Stop builds** (para ele não publicar
mais nada do repositório — lá não vale o `.assetsignore`, então ele publicaria as anotações, os testes e as regras).
Depois disso dá para apagar o site (**Site configuration → Danger zone → Delete this site**), sempre depois de tirar o endereço do Firebase.
Se algum celular ainda tiver o app instalado pelo endereço antigo, desinstale e instale de novo pelo endereço atual.

## 4. Deixar o repositório privado

No GitHub: **Settings → General → Danger Zone → Change repository visibility → Private**.
(O GitHub Pages para de funcionar, mas o site continua no Cloudflare.)

## Como a proteção funciona

- O endereço do site é público, mas quem não fizer login só vê a tela **“Entrar com Google”**.
- Os dados ficam no Firestore, e as regras (`firestore.rules`) só liberam leitura/escrita para e-mails
  verificados que estejam na lista `acesso/permitidos`. Essa lista não pode ser alterada pelo app —
  só por você, no console do Firebase.
- Os valores em `firebase-config.js` não são senha; servem apenas para o app saber qual projeto usar.

## Atualizar as regras do Firebase (quando o app mudar)

Sempre que o arquivo [`firestore.rules`](firestore.rules) mudar, cole a versão nova no Firebase:
**Firestore Database → Regras** → apague tudo → cole o conteúdo do arquivo → **Publicar**.

- Novembro/2026: entrou a regra `triagens`, que deixa a triagem de extrato continuar em qualquer
  aparelho. Sem ela, a triagem funciona, mas fica salva só no aparelho onde começou.
- Novembro/2026: entrou a regra `categorias`, para as categorias criadas valerem em todos os
  aparelhos. Sem ela, as categorias ficam salvas só no aparelho onde foram criadas.
- Novembro/2026: entrou a regra `agendados` (lançamentos futuros). Sem ela, os agendamentos ficam
  salvos só no aparelho onde foram criados.
- Novembro/2026: entraram as regras `tarefas` e `pessoas` (calendário). Sem elas, o calendário
  fica salvo só no aparelho onde foi usado.
- Novembro/2026: entrou a regra `cotacoes`. Sem ela, as cotações ficam salvas só no aparelho.
- Novembro/2026: entrou a regra `compras` (lista de compras). Sem ela, a lista fica salva só no aparelho
  e o outro celular não vê.

## Avisos no Telegram do calendário

Os avisos saem pela mesma ponte do Google (Apps Script) da planilha de cidades, por um robô do
Telegram que é só seu (gratuito e oficial).

1. **Criar o robô:** no Telegram, procure **@BotFather** (tem o selo azul), toque em **Iniciar** e mande
   `/newbot`. Ele pede um nome (ex.: *Meu Controle*) e depois um usuário que termine em `bot`
   (ex.: *meucontrole_gustavo_bot*). No fim ele manda um **token** (algo como `123456789:AAH…`).
   Esse token é senha: não mande para ninguém.
2. **Atualizar a ponte:** abra o projeto do Apps Script, apague o código e cole o de
   [`apps-script/Codigo.gs`](apps-script/Codigo.gs). Cole o token em `TELEGRAM_TOKEN` (entre as aspas). Salve.
3. **Publicar a versão nova** (o endereço continua o mesmo): **Implantar → Gerenciar implantações →
   lápis (editar) → Versão: Nova versão → Implantar**.
4. **Ligar o relógio dos avisos:** no editor, escolha a função **instalarAvisos** e clique em **Executar**.
   Aceite as permissões. O relógio roda a cada 5 minutos (lembretes na hora das rotinas). Se você rodou
   antes de novembro/2026 (versão de hora em hora), rode de novo.
5. **Conectar o grupo do casal:** no Telegram, crie um grupo com vocês dois. No app, **Configurações →
   Pessoas e Telegram → Conectar grupo**: o Telegram pergunta em qual grupo pôr o robô; escolha o de
   vocês. O robô dá "Oi, casal!" no grupo. Volte ao app, toque em **🔄 Atualizar** e em **Enviar teste**.
   (Se preferir cada um no privado: **Conectar** ao lado de cada nome, no celular de cada um.)

Como funciona: quando alguém cria uma tarefa para o outro, chega uma mensagem na hora. Enquanto a
pessoa não tocar em **👀 Vi**, todo dia às 8h chega um resumo com o que falta ver (e o que é para hoje).

## ✨ IA (Google Gemini) para preencher os campos

Os botões **✨ Com IA** (Início, Finanças, Agenda e dentro de cada cotação) mandam o que você escreveu,
falou ou fotografou para o Gemini, pela mesma ponte do Apps Script. A IA só preenche as janelas: você
confere e salva. A chave fica só no Apps Script (o site não vê).

1. **Criar a chave (grátis):** entre em https://aistudio.google.com/apikey com a sua conta Google →
   **Create API key** (Criar chave de API). Copie a chave (começa com `AIza…` ou, nas chaves novas, com `AQ.`). É senha: não mande para ninguém.
   Não ative cobrança (billing) nesse projeto: assim ele fica só no limite grátis e, se passar, a IA só recusa.
   **Use um projeto separado do Firebase:** na hora de criar, escolha **Create API key in new project** (ou um projeto
   que não seja o `projetogustavoapp-88b20`). Motivo: a chave do Firebase que está no site é pública; se a IA estiver
   ligada no mesmo projeto, qualquer pessoa poderia usar essa chave pública para gastar o limite grátis da IA de vocês.
2. **Atualizar a ponte:** cole o código novo de [`apps-script/Codigo.gs`](apps-script/Codigo.gs) no Apps Script,
   preencha de novo `TELEGRAM_TOKEN` e cole a chave em `GEMINI_KEY` (entre as aspas). Salve.
3. **Testar no editor (opcional):** escolha a função **testarIA** e clique em **Executar**. No registro
   deve aparecer `"ok":true` com um lançamento de R$ 45,90.
4. **Publicar a versão nova:** **Implantar → Gerenciar implantações → lápis → Versão: Nova versão → Implantar**.

**Se a chave do Gemini já foi criada no projeto do Firebase** (no AI Studio → API keys, a coluna do projeto mostra
`projetogustavoapp-88b20`), limite a chave pública do Firebase só ao que o app usa:
1. Abra https://console.cloud.google.com, escolha o projeto `projetogustavoapp-88b20`.
2. **APIs e serviços → Credenciais** → clique na chave **Browser key (auto created by Firebase)** (o valor é o mesmo do
   `firebase-config.js`).
3. Em **Restrições de API**, marque **Restringir chave** e escolha só: **Identity Toolkit API**, **Token Service API** e
   **Cloud Firestore API**. Salve.
4. Abra o app e confira se o login e os dados continuam funcionando (pode levar até 5 minutos para valer). Se o login
   parar, volte em **Restrições de API → Não restringir a chave** e me avise.
Outra saída (ou além disso): criar uma chave nova do Gemini num projeto separado, colar no `GEMINI_KEY` da ponte e
apagar a antiga no AI Studio.

Privacidade: no plano grátis o Google pode usar o que é enviado para melhorar os produtos dele. O app só
manda o texto/arquivo daquele pedido, os nomes das categorias e o primeiro nome das pessoas da Agenda.

## 🏦 Buscar do banco (Pluggy / Open Finance)

O app **importa sozinho do banco uma vez por dia** (quando alguém abre o app) e lança direto nas Finanças, sem triagem.
Você só edita se algo vier errado. Também dá para buscar na hora em **Finanças → 🔄 Atualizar do banco**. Não duplica: o que veio
do banco não entra de novo, e o que você já tinha lançado à mão (mesmo valor e dia) só é ligado ao banco.
Em **Mais → Configurações → 🏦 Banco (Pluggy)**: ligar/desligar o automático e dizer de que banco e de quem é cada conta.
Movimentação de hoje não apareceu? O Meu Pluggy atualiza os bancos **1 vez por dia**, e compras ainda **pendentes** só entram
quando o banco efetivar. O app mostra quando o banco foi atualizado pela última vez; a Pluggy não deixa o app pedir atualização (conexão
MeuPluggy), mas dá para atualizar a conexão no **meu.pluggy.ai** (atalho em Configurações) e depois tocar em **🔄 Atualizar do banco**.
Lá também tem **🧹 Apagar e recomeçar pelo banco**: baixa um backup, apaga os lançamentos (só os dos bancos conectados, ou
todos) e busca tudo de novo desde a data que você escolher. Descrições e categorias que você já tinha arrumado voltam nos
mesmos movimentos.

Uso pessoal (grátis): conector **MeuPluggy**.
1. Crie a conta em **https://meu.pluggy.ai** e conecte lá os seus bancos (Open Finance).
2. Em **https://dashboard.pluggy.ai**: **Dados Financeiros → Customização → Lista de conectores** → marque **MeuPluggy** → Salvar.
   Depois abra o **Demo** (Conecte um item demo → Conectar) → **Conectar conta** → **MeuPluggy** → entre com o login do Meu Pluggy e
   autorize, **uma vez para cada banco** que você tem no Meu Pluggy. Em cada item, **Ver JSON** → copie o campo **`itemId`**
   (não o `id` das contas, nem o código que aparece no endereço de meu.pluggy.ai). Funciona mesmo depois do teste do dashboard acabar. Faça isso dentro dos dias de teste do dashboard: depois do teste, as conexões continuam,
   mas não dá para criar novas.
3. No dashboard, copie o **Client ID** e o **Client Secret** da aplicação. O Secret é senha: não mande para ninguém.
4. No Apps Script, cole o código novo de [`apps-script/Codigo.gs`](apps-script/Codigo.gs), preencha de novo
   `TELEGRAM_TOKEN` e `GEMINI_KEY` e preencha `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e
   `PLUGGY_ITENS` (o Item ID entre aspas, dentro dos colchetes). Salve.
5. **Testar no editor (opcional):** escolha **testarPluggy** → **Executar**. No registro aparecem as suas contas.
6. **Publicar:** **Implantar → Gerenciar implantações → lápis → Versão: Nova versão → Implantar**.

Transações ainda pendentes no banco ficam de fora até serem efetivadas. Os dados são atualizados pelo Meu Pluggy;
se uma conexão der erro, reconecte o banco em meu.pluggy.ai.

Extras que vêm junto:
- **Início → 🏦 Bancos e cartões:** saldo real das contas, caixinhas, investimentos e, para cada cartão, a fatura, o vencimento e
  quanto do limite foi usado, com o botão **📅 Agendar o pagamento da fatura**.
- **Aviso diário no Telegram (9h):** transações novas para revisar, fatura vencendo em até 3 dias e limite do cartão acima de 80%.
  Usa o mesmo relógio dos avisos do calendário (`instalarAvisos`). Para testar na hora: função **testarAvisoBanco** → Executar.
- **Finanças → 💳 Parcelas que vêm por aí**, **Planos → 🔗 Ligar a uma caixinha ou investimento** e, em **Lançamentos futuros**,
  **🔁 Parece que se repete todo mês** (sugestões para agendar).

## Lista de quem pode usar o app (uma só)

Quem pode entrar no app **e** usar a ponte do Google (IA, bancos, Telegram, cidades) é a lista do Firebase:
console do Firebase → **Firestore Database** → coleção `acesso` → documento `permitidos` → campo `emails`.
Para incluir ou tirar alguém, mude só ali. A ponte confere o login lendo esse documento com o login da pessoa,
por isso as regras (`firestore.rules`) deixam quem está na lista ler o documento `acesso/permitidos`.
