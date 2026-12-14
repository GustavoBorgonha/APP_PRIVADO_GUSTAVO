/**
 * Meu Controle — ponte entre o app e o Google:
 *   - planilha "Cidades_SC_visitadas" (aba Cidades);
 *   - avisos no Telegram das tarefas do calendário (robô próprio, criado no @BotFather);
 *   - "✨ Com IA": manda o texto/foto para o Google Gemini e devolve os campos preenchidos;
 *   - "🏦 Banco": lê contas, faturas, investimentos e transações na Pluggy (Open Finance, conector MeuPluggy).
 *
 * Como instalar (passo a passo no CONFIGURAR.md):
 *   1. Na planilha: Extensões → Apps Script (ou crie um projeto novo em https://script.google.com).
 *      Apague o que houver e cole este código.
 *   2. Quem pode usar é a lista do Firebase (acesso/permitidos). As regras (firestore.rules) precisam deixar
 *      quem está na lista ler esse documento: cole o firestore.rules do repositório no console antes.
 *   3. Implantar → Nova implantação → App da Web
 *        Executar como: Eu  ·  Quem pode acessar: Qualquer pessoa
 *   4. Autorize e copie o endereço que termina em /exec.
 *   5. Telegram: crie o robô no @BotFather e cole o código (token) dele em TELEGRAM_TOKEN, aqui embaixo.
 *   5b. IA: crie a chave grátis em https://aistudio.google.com/apikey e cole em GEMINI_KEY, aqui embaixo.
 *   5c. Pluggy: cole o Client ID, o Client Secret e o(s) Item ID(s) do MeuPluggy em PLUGGY_..., aqui embaixo.
 *   6. Avisos do calendário: no editor, escolha a função "instalarAvisos" e clique em Executar (1 vez só).
 *      Ela cria o relógio que manda o resumo diário às 8h e reenvia avisos que falharam.
 *   Chaves: depois da 1ª vez ficam guardadas (Propriedades do script). Ao trocar o código, pode colar o arquivo novo inteiro;
 *   as linhas COLE_AQUI podem ficar assim que a ponte usa as chaves guardadas.
 *   Ao trocar o código: Implantar → Gerenciar implantações → lápis → Versão: "Nova versão" → Implantar
 *   (assim o endereço /exec continua o mesmo).
 *
 * Segurança: o endereço é público, mas a ponte só responde se o app mandar um login
 * válido do Firebase de um e-mail da lista de acesso do Firebase. Ela só mexe nas colunas
 * "Visitei?", "Data da visita" e "Observações" da aba "Cidades".
 */

// Versão desta ponte: o app avisa "Atualize a ponte" quando espera uma versão mais nova (PONTE_ESPERADA no app).
const VERSAO_PONTE = 2;
// Chaves (token do Telegram, Gemini, Pluggy): o que você colar aqui fica guardado nas Propriedades do script.
// Nas próximas atualizações, pode colar o código novo inteiro SEM colar as chaves de novo: a ponte usa as guardadas.
function chaveGuardada(nome, colado) {
  const vazio = function (v) { return Array.isArray(v) ? !v.filter(function (x) { return x && String(x).indexOf('COLE_AQUI') < 0; }).length : !v || String(v).indexOf('COLE_AQUI') >= 0; };
  let props = null; try { props = PropertiesService.getScriptProperties(); } catch (e) { return colado; }
  const k = 'chave_' + nome;
  if (!vazio(colado)) {
    const txt = JSON.stringify(colado);
    if (props.getProperty(k) !== txt) props.setProperty(k, txt);
    return colado;
  }
  try { const g = JSON.parse(props.getProperty(k) || 'null'); return vazio(g) ? colado : g; } catch (e) { return colado; }
}

// Chave pública do Firebase do app (a mesma do firebase-config.js; não é senha).
const FIREBASE_API_KEY = 'AIzaSyCxPbRVCEDeH0dod1imsw5QLFJfKVw7Nis';
// ID do projeto do Firebase (o "projectId" do firebase-config.js; não é senha).
const FIREBASE_PROJETO = 'projetogustavoapp-88b20';
// Quem pode usar a ponte: os mesmos e-mails da lista do Firebase (documento acesso/permitidos, campo "emails").
// Não há mais lista aqui: incluir ou tirar alguém é só no console do Firebase.
// Código (token) do robô do Telegram, que o @BotFather manda ao criar o robô. É senha: não mostre a ninguém.
const TELEGRAM_TOKEN = chaveGuardada('TELEGRAM_TOKEN', 'COLE_AQUI_O_TOKEN_DO_BOTFATHER');
// Chave da IA (Google Gemini), criada em https://aistudio.google.com/apikey. É senha: não mostre a ninguém.
// Use sem cobrança ativada no projeto: assim fica só no limite grátis (ao passar do limite, a IA só recusa).
const GEMINI_KEY = chaveGuardada('GEMINI_KEY', 'COLE_AQUI_A_CHAVE_DO_GEMINI');
// Modelos em ordem de preferência ("latest" = versão mais nova do Flash; se um estiver no limite, tenta o próximo).
const GEMINI_MODELOS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
// Pluggy (dashboard.pluggy.ai → Aplicações). O Client Secret é senha: não mostre a ninguém.
const PLUGGY_CLIENT_ID = chaveGuardada('PLUGGY_CLIENT_ID', 'COLE_AQUI_O_CLIENT_ID');
const PLUGGY_CLIENT_SECRET = chaveGuardada('PLUGGY_CLIENT_SECRET', 'COLE_AQUI_O_CLIENT_SECRET');
// Item ID da conexão MeuPluggy (aparece no dashboard depois de conectar). Mais de um: ['id1', 'id2'].
const PLUGGY_ITENS = chaveGuardada('PLUGGY_ITENS', ['COLE_AQUI_O_ITEM_ID']);
const ABA = 'Cidades';
// A planilha é aberta pelo ID: funciona tanto colado dentro da planilha quanto num projeto novo em script.google.com.
const PLANILHA_ID = '1pkkeJRWrSxaPUr93GzzqH0mPm-cBv3GuuGqb31PE5Y8';
// Colunas da aba Cidades: A Município · B Microrregião · C Mesorregião · D Visitei? · E Data da visita · F Observações · G Latitude · H Longitude

function doGet() {
  return resposta({ ok: true, info: 'Ponte do Meu Controle funcionando. O app usa este endereço.' });
}

function doPost(e) {
  try {
    const pedido = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const login = conferirLogin(pedido.token);
    if (!login.ok) return resposta({ ok: false, erro: 'nao-autorizado', motivo: login.motivo });
    if (pedido.acao === 'tarefas') return resposta(receberTarefas(pedido));
    if (pedido.acao === 'telegram') return resposta(estadoTelegram(pedido));
    if (pedido.acao === 'teste') return resposta(testeAviso(pedido.pessoa || {}));
    if (pedido.acao === 'ia') return resposta(perguntarIA(pedido));
    if (pedido.acao === 'pluggy') return resposta(pluggy(pedido));
    if (pedido.acao === 'backup') return resposta(guardarBackup(pedido));
    if (pedido.acao && ['ler', 'salvar'].indexOf(pedido.acao) < 0) return resposta({ ok: false, erro: 'acao-desconhecida' });
    const aba = SpreadsheetApp.openById(PLANILHA_ID).getSheetByName(ABA);
    if (!aba) return resposta({ ok: false, erro: 'aba-nao-encontrada' });
    if (pedido.acao === 'salvar' && Array.isArray(pedido.mudancas) && pedido.mudancas.length) {
      const trava = LockService.getScriptLock();
      trava.waitLock(20000);
      try { salvar(aba, pedido.mudancas); } finally { trava.releaseLock(); }
    }
    return resposta({ ok: true, cidades: ler(aba), em: new Date().toISOString() });
  } catch (err) {
    return resposta({ ok: false, erro: String((err && err.message) || err) });
  }
}

function resposta(obj) {
  if (obj && typeof obj === 'object') obj.versaoPonte = VERSAO_PONTE;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Confere o login com o Firebase e se o e-mail está na lista. Guarda o resultado por 5 minutos.
// Devolve { ok, motivo } — o motivo aparece no aviso do app quando algo dá errado.
function conferirLogin(token) {
  if (!token || typeof token !== 'string' || token.length > 4000) return { ok: false, motivo: 'O app não mandou o login.' };
  const cache = CacheService.getScriptCache();
  const chave = 'login_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  if (cache.get(chave)) return { ok: true };
  // Antes de perguntar ao Firebase (o que gasta a cota diária de acessos externos do Google), olha o próprio login:
  // pedido de quem não é do app (lixo, login vencido, outro projeto, outro e-mail) é recusado aqui, de graça.
  const previa = previaLogin(token);
  if (previa) return { ok: false, motivo: previa };
  // Limite de logins recusados pelo Firebase por hora: se alguém ficar tentando, a ponte para de perguntar.
  // Quem já entrou antes (o "uid" da conta, que não é público, fica guardado depois que o Firebase confirma) tem um
  // limite só seu: um estranho mandando logins falsos esgota o limite geral, mas não tranca quem é do app.
  const sub = String((dadosDoLogin(token) || {}).user_id || (dadosDoLogin(token) || {}).sub || '');
  const props = PropertiesService.getScriptProperties();
  let conhecidos = [];
  try { conhecidos = JSON.parse(props.getProperty('uidsVerificados') || '[]'); } catch (e) { conhecidos = []; }
  const subOk = /^[A-Za-z0-9]{20,64}$/.test(sub);
  const conhecido = subOk && conhecidos.indexOf(sub) >= 0;
  const chaveFalhas = conhecido ? 'loginFalhas_' + sub : 'loginFalhas';
  // A vaga é reservada (sob trava) ANTES de perguntar ao Firebase: pedidos ao mesmo tempo não passam do limite.
  // Se o login for aceito, a vaga é devolvida.
  const muda = function (delta) {
    const trava = LockService.getScriptLock();
    if (!trava.tryLock(10000)) return null;
    try {
      const n = Number(cache.get(chaveFalhas) || 0);
      if (delta > 0 && n >= (conhecido ? 30 : 60)) return null;
      cache.put(chaveFalhas, String(Math.max(0, n + delta)), 3600);
      return n + delta;
    } finally { trava.releaseLock(); }
  };
  if (muda(1) === null) return { ok: false, motivo: 'Muitas tentativas de login recusadas na última hora. Tente de novo mais tarde.' };
  // Uma lista só: a ponte lê o documento acesso/permitidos do Firestore COM o login de quem pediu. O Firebase
  // confere a assinatura do login e as regras (firestore.rules → autorizado()); se ele deixar ler, a pessoa está na lista.
  const r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJETO + '/databases/(default)/documents/acesso/permitidos?mask.fieldPaths=x', {
    method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
  });
  if (r.getResponseCode() !== 200) {
    const cod = r.getResponseCode();
    // Firebase fora do ar ou sem cota do dia (429/5xx) não é login recusado: quem já entrou antes não perde vaga
    // (senão um problema do Firebase trancaria o casal fora da ponte por 1 hora). Estranho continua contando.
    if (cod !== 401 && cod !== 403 && conhecido) { muda(-1); return { ok: false, motivo: 'O Firebase não respondeu agora (' + cod + '). Tente de novo daqui a pouco.' }; }
    // Saiu da lista: deixa de ter limite próprio.
    if (cod === 403 && conhecido) props.setProperty('uidsVerificados', JSON.stringify(conhecidos.filter(function (u) { return u !== sub; })));
    return { ok: false, motivo: cod === 403 ? 'Este e-mail não está na lista de acesso do Firebase (acesso/permitidos), ou as regras do Firebase estão desatualizadas (cole o firestore.rules novo no console).'
      : 'O Firebase não confirmou o login (' + cod + ').' };
  }
  muda(-1);
  const email = String((dadosDoLogin(token) || {}).email || '').toLowerCase();
  // Guarda por até 5 minutos, mas nunca além do vencimento do próprio login.
  const resta = Math.floor(Number((dadosDoLogin(token) || {}).exp || 0) - Date.now() / 1000);
  if (resta > 30) cache.put(chave, email, Math.min(300, resta - 10));
  if (subOk && !conhecido) props.setProperty('uidsVerificados', JSON.stringify(conhecidos.concat(sub).slice(-10)));
  return { ok: true };
}

// Lê o conteúdo do login (sem conferir a assinatura: isso quem faz é o Firebase) e devolve o motivo para recusar, ou ''.
function previaLogin(token) {
  const d = dadosDoLogin(token);
  if (!d) return 'O login enviado não é um login do Firebase.';
  if (d.aud !== FIREBASE_PROJETO || d.iss !== 'https://securetoken.google.com/' + FIREBASE_PROJETO) return 'O login é de outro projeto do Firebase (confira FIREBASE_PROJETO).';
  if (!(Number(d.exp) > Date.now() / 1000)) return 'O login venceu. Feche e abra o app de novo.';
  if (d.email_verified !== true) return 'O e-mail da conta não está verificado.';
  return '';
}
function dadosDoLogin(token) {
  const partes = String(token).split('.');
  if (partes.length !== 3) return null;
  try {
    const b = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    const d = JSON.parse(Utilities.newBlob(Utilities.base64Decode(b + '==='.slice((b.length + 3) % 4))).getDataAsString());
    return d && typeof d === 'object' ? d : null;
  } catch (e) { return null; }
}

// Texto que começa com = + - @ viraria fórmula na planilha: ganha um ' na frente (a planilha mostra só o texto).
function semFormula(v) { v = String(v == null ? '' : v).slice(0, 2000); return /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }

// Devolve todas as cidades como texto, do jeito que aparecem na planilha.
function ler(aba) {
  const ultima = aba.getLastRow();
  if (ultima < 2) return [];
  return aba.getRange(2, 1, ultima - 1, 8).getDisplayValues().filter(function (r) { return r[0]; });
}

// Grava "Visitei?", "Data da visita" e "Observações" das cidades alteradas no app.
function salvar(aba, mudancas) {
  const ultima = aba.getLastRow();
  if (ultima < 2) return;
  const nomes = aba.getRange(2, 1, ultima - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim(); });
  mudancas.forEach(function (m) {
    const i = nomes.indexOf(String(m.municipio || '').trim());
    if (i < 0) return;
    aba.getRange(i + 2, 4, 1, 3).setValues([[m.visitei ? 'Sim' : 'Não', semFormula(m.data), semFormula(m.obs)]]);
  });
  SpreadsheetApp.flush();
}

// Diagnóstico: no editor, escolha "testarChave" e clique em Executar; o resultado aparece no "Registro de execução".
// Chave certa  → 400 ... INVALID_ID_TOKEN  (normal: o teste manda um login falso de propósito)
// Chave errada → 400 ... API key not valid
function testarChave() {
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: 'teste' }), muteHttpExceptions: true,
  });
  Logger.log('Chave usada: ' + FIREBASE_API_KEY + ' (' + FIREBASE_API_KEY.length + ' caracteres)');
  Logger.log(r.getResponseCode() + ' ' + r.getContentText());
}


/* =========================================================
   Avisos no Telegram das tarefas do calendário
   O app manda as tarefas abertas (e as pessoas) sempre que algo muda. A ponte guarda isso e:
     - na hora: avisa cada pessoa de uma tarefa que ela ainda não viu (uma vez por tarefa);
     - todo dia às 8h (relógio criado por instalarAvisos): manda um resumo por pessoa com o que
       ela ainda não viu e o que é para hoje;
     - na hora de cada tarefa/rotina: lembrete no começo de cada período e, se não marcar como feito,
       outro no fim (rotina com "só lembrete" não cobra).
   Grupo (recomendado): no app, "Conectar grupo" abre o Telegram para pôr o robô num grupo do casal
   (o Telegram manda /start grupo lá). Com grupo ligado, tudo vai para o grupo, uma vez só.
   Sem grupo: cada pessoa toca em "Conectar" no app (abre o robô com /start <id da pessoa>).
   A ponte lê essas mensagens (getUpdates) e guarda os chats nas Propriedades do script.
   Nada disso grava no Firebase.
   ========================================================= */
const FUSO = 'America/Sao_Paulo';
const HORA_RESUMO = 8;

function temToken() { return TELEGRAM_TOKEN && TELEGRAM_TOKEN.indexOf('COLE_AQUI') < 0; }

function telegram(metodo, dados) {
  const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + TELEGRAM_TOKEN + '/' + metodo, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(dados || {}), muteHttpExceptions: true,
  });
  let j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) { j = { ok: false, description: r.getContentText().slice(0, 140) }; }
  return j;
}

// Segurança do robô: qualquer pessoa no Telegram pode mandar "/start alguma-coisa" para ele. Por isso o chat só
// é ligado com um código de uso único que a ponte entrega ao app (só para quem fez login) e que vale 30 minutos.
// O app põe o código no link "Conectar"; um "/start" sem código válido é ignorado. Só há código para quem ainda
// não está ligado, e uma ligação existente nunca é trocada por código: para trocar, "Desconectar" no app antes.
// Assim, quem sair da lista de acesso não consegue desviar os avisos com um código guardado.
const VALIDADE_CODIGO_TG = 30 * 60 * 1000;
function codigosTg() {
  const cods = JSON.parse(PropertiesService.getScriptProperties().getProperty('tgCodigos') || '{}');
  Object.keys(cods).forEach(function (c) { if (!cods[c] || cods[c].ate < Date.now()) delete cods[c]; });
  return cods;
}
// Um código para cada alvo (id da pessoa ou "_grupo"); reaproveita o que ainda vale por mais de 10 minutos.
function codigosPara(alvos) {
  const cods = codigosTg(), saida = {};
  alvos.forEach(function (alvo) {
    let c = Object.keys(cods).filter(function (k) { return cods[k].alvo === alvo && cods[k].ate - Date.now() > 6e5; })[0];
    if (!c) {
      c = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
      cods[c] = { alvo: alvo, ate: Date.now() + VALIDADE_CODIGO_TG };
    }
    saida[alvo] = c;
  });
  PropertiesService.getScriptProperties().setProperty('tgCodigos', JSON.stringify(cods));
  return saida;
}

// Lê quem tocou em "Iniciar" no robô (com um código válido) e guarda o chat de cada pessoa.
function lerTelegram() {
  if (!temToken()) return {};
  const props = PropertiesService.getScriptProperties();
  const chats = JSON.parse(props.getProperty('tgChats') || '{}');
  const cods = codigosTg(), cache = CacheService.getScriptCache();
  const offset = Number(props.getProperty('tgOffset') || 0);
  // Lê até 5 páginas de 100 por vez: se alguém lotar o robô de mensagens, o "/start" de vocês não fica preso no fim da fila.
  let ultimo = offset - 1, lista = [];
  for (let pag = 0; pag < 5; pag++) {
    const j = telegram('getUpdates', { offset: ultimo + 1, timeout: 0, limit: 100, allowed_updates: ['message'] });
    if (!j.ok) { if (pag === 0) throw new Error('Telegram: ' + (j.description || 'erro')); break; }
    const r = j.result || [];
    r.forEach(function (u) { ultimo = Math.max(ultimo, u.update_id); });
    lista = lista.concat(r);
    if (r.length < 100) break;
  }
  ultimo = offset - 1;
  lista.forEach(function (u) {
    ultimo = Math.max(ultimo, u.update_id);
    const m = u.message; if (!m || !m.chat) return;
    if (m.migrate_to_chat_id && chats._grupo === m.chat.id) chats._grupo = m.migrate_to_chat_id;   // grupo virou supergrupo
    if (!m.text) return;
    if (!/^\/start/.test(m.text)) return;
    const cod = (m.text.match(/^\/start(?:@\S+)?\s+([a-f0-9]{40})\s*$/) || [])[1];
    const pend = cod && cods[cod];
    const grupo = /group/.test(String(m.chat.type || ''));
    if (!pend || (pend.alvo === '_grupo') !== grupo) {
      // Responde no máximo 1 vez a cada 6 horas por chat (para ninguém gastar a cota mandando mensagens).
      // E no máximo 20 respostas dessas por hora no total (muitos chats diferentes não gastam a cota).
      const k = 'tgNao_' + m.chat.id, total = Number(cache.get('tgNaoTotal') || 0);
      if (!cache.get(k) && total < 20) {
        cache.put(k, '1', 21600); cache.put('tgNaoTotal', String(total + 1), 3600);
        telegram('sendMessage', { chat_id: m.chat.id, text: 'Este link não vale (vencido, já usado ou de outra pessoa). Gere um novo no app: Configurações → Pessoas e Telegram → Conectar.' });
      }
      return;
    }
    delete cods[cod];
    if (chats[pend.alvo] && chats[pend.alvo] !== m.chat.id) {
      telegram('sendMessage', { chat_id: m.chat.id, text: 'Já existe um chat ligado para isso. Desconecte no app primeiro (Configurações → Pessoas e Telegram).' });
      return;
    }
    if (pend.alvo === '_grupo') {
      chats._grupo = m.chat.id;
      telegram('sendMessage', { chat_id: m.chat.id, text: '🐼 Oi, casal! A partir de agora os avisos do calendário do Meu Controle chegam neste grupo. Voltem ao app e toquem em 🔄 Atualizar.' });
    } else {
      chats[pend.alvo] = m.chat.id;
      telegram('sendMessage', { chat_id: m.chat.id, text: '🐼 Pronto! Os avisos do calendário do Meu Controle vão chegar aqui. Pode voltar para o app e tocar em 🔄 Atualizar.' });
    }
  });
  props.setProperty('tgChats', JSON.stringify(chats));
  props.setProperty('tgCodigos', JSON.stringify(cods));
  if (ultimo >= offset) props.setProperty('tgOffset', String(ultimo + 1));
  return chats;
}

function estadoTelegram(pedido) {
  if (!temToken()) return { ok: true, semToken: true, ligados: [] };
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    let bot = props.getProperty('tgBot');
    if (!bot) {
      const me = telegram('getMe');
      if (!me.ok) return { ok: true, ligados: [], erroTelegram: 'O Telegram recusou o token do robô (' + (me.description || 'erro') + '). Confira TELEGRAM_TOKEN.' };
      bot = me.result.username; props.setProperty('tgBot', bot);
    }
    const chats = lerTelegram();
    // O app manda os ids das pessoas cadastradas: chats de quem não é pessoa do app são esquecidos.
    const ids = (Array.isArray(pedido && pedido.pessoas) ? pedido.pessoas : []).map(String).filter(function (x) { return /^[\w-]{1,64}$/.test(x); }).slice(0, 20);
    if (ids.length) {
      let mudou = false;
      Object.keys(chats).forEach(function (k) { if (k !== '_grupo' && ids.indexOf(k) < 0) { delete chats[k]; mudou = true; } });
      if (mudou) PropertiesService.getScriptProperties().setProperty('tgChats', JSON.stringify(chats));
    }
    // "Desconectar" no app: tira a ligação e invalida todos os códigos pendentes.
    const desligar = pedido && typeof pedido.desligar === 'string' ? pedido.desligar : '';
    if (desligar && (desligar === '_grupo' || ids.indexOf(desligar) >= 0)) {
      delete chats[desligar];
      props.setProperty('tgChats', JSON.stringify(chats));
      props.deleteProperty('tgCodigos');
    }
    const livres = ids.filter(function (k) { return !chats[k]; }).concat(chats._grupo ? [] : ['_grupo']);
    return { ok: true, bot: bot, ligados: Object.keys(chats).filter(function (k) { return k !== '_grupo'; }), grupo: !!chats._grupo,
      codigos: codigosPara(livres) };
  } catch (e) {
    return { ok: true, ligados: [], erroTelegram: String((e && e.message) || e) };
  } finally { trava.releaseLock(); }
}

function receberTarefas(pedido) {
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    const dados = {
      tarefas: Array.isArray(pedido.tarefas) ? pedido.tarefas.slice(0, 500) : [],
      pessoas: Array.isArray(pedido.pessoas) ? pedido.pessoas.slice(0, 20) : [],
      site: String(pedido.site || ''), em: new Date().toISOString(),
      semana: pedido.semana && typeof pedido.semana === 'object' ? pedido.semana : null,
    };
    guardarGrande('tarefas', dados);
    const r = avisarNovas(dados);
    return { ok: true, enviados: r.enviados, falhas: r.falhas };
  } finally { trava.releaseLock(); }
}

const html = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

// Para onde vão o aviso do banco e o resumo da semana: o grupo do casal ou o chat de cada pessoa cadastrada no app.
function destinosCasa(chats) {
  if (chats._grupo) return [chats._grupo];
  const ids = (((lerGrande('tarefas') || {}).pessoas) || []).map(function (p) { return String(p.id); });
  return ids.map(function (k) { return chats[k]; }).filter(Boolean);
}

// Avisa cada pessoa das tarefas que ela ainda não viu e que ainda não foram avisadas.
// Tarefa alterada (dia/hora/texto) conta como nova.
function avisarNovas(dados) {
  let chats = {};
  try { chats = lerTelegram(); } catch (e) { return { enviados: 0, falhas: [String(e.message || e)] }; }
  const props = PropertiesService.getScriptProperties();
  const avisados = JSON.parse(props.getProperty('avisados') || '{}');
  const pessoas = {}; dados.pessoas.forEach(function (p) { pessoas[p.id] = p; });
  const novo = {}, falhas = []; let enviados = 0;
  const primeiro = function (id) { return pessoas[id] ? html(pessoas[id].nome.split(' ')[0]) : ''; };
  if (chats._grupo) {
    // Grupo: uma mensagem por tarefa, dizendo para quem é e quem ainda não viu.
    dados.tarefas.forEach(function (t) {
      const falta = (t.para || []).filter(function (pid) { return (t.vistos || []).indexOf(pid) < 0; });
      if (!falta.length) return;
      const chave = t.id + '|grupo|' + (t.alterada || '');
      if (avisados[chave]) { novo[chave] = avisados[chave]; return; }
      const texto = '🐼 <b>' + (ehRotina(t) ? 'Nova rotina' : 'Nova tarefa') + (primeiro(t.por) ? ' de ' + primeiro(t.por) : '') + '</b>\n' + html(t.titulo) + '\n📅 ' + quando(t) +
        '\n👤 Para: ' + (t.para || []).map(primeiro).filter(Boolean).join(' e ') +
        '\n\nAbram o app e toquem em "👀 Vi" para parar os avisos.' + (dados.site ? '\n' + html(dados.site) : '');
      const r = mandar(chats._grupo, texto);
      if (r.enviado) { novo[chave] = new Date().toISOString(); enviados++; } else falhas.push('Grupo: ' + r.resposta);
    });
    props.setProperty('avisados', JSON.stringify(novo));
    return { enviados: enviados, falhas: falhas };
  }
  dados.tarefas.forEach(function (t) {
    (t.para || []).forEach(function (pid) {
      const chave = t.id + '|' + pid + '|' + (t.alterada || '');
      if ((t.vistos || []).indexOf(pid) >= 0) return;
      if (avisados[chave]) { novo[chave] = avisados[chave]; return; }
      if (!chats[pid]) return;
      const autor = pessoas[t.por] ? pessoas[t.por].nome.split(' ')[0] : '';
      const texto = '🐼 <b>' + (ehRotina(t) ? 'Nova rotina' : 'Nova tarefa') + (autor ? ' de ' + html(autor) : '') + '</b>\n' + html(t.titulo) + '\n📅 ' + quando(t) +
        '\n\nAbra o app e toque em "👀 Vi" para parar os avisos.' + (dados.site ? '\n' + html(dados.site) : '');
      const r = mandar(chats[pid], texto);
      if (r.enviado) { novo[chave] = new Date().toISOString(); enviados++; }
      else falhas.push((pessoas[pid] ? pessoas[pid].nome : pid) + ': ' + r.resposta);
    });
  });
  props.setProperty('avisados', JSON.stringify(novo));   // só guarda o que ainda existe
  return { enviados: enviados, falhas: falhas };
}

// Relógio a cada 5 minutos (criado por instalarAvisos): reenvia o que falhou, lembra na hora e manda o resumo das 8h.
function avisosDeHora() {
  try { pluggyDiario(); } catch (e) { Logger.log('Aviso do banco: ' + e); }
  try { resumoDaSemana(); } catch (e) { Logger.log('Resumo da semana: ' + e); }
  const dados = lerGrande('tarefas');
  if (!dados || !temToken()) return;
  const trava = LockService.getScriptLock();
  trava.waitLock(20000);
  try {
    avisarNovas(dados);
    const chats = JSON.parse(PropertiesService.getScriptProperties().getProperty('tgChats') || '{}');
    lembrarNaHora(dados, chats);
    const props = PropertiesService.getScriptProperties();
    const hojeTxt = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
    const hora = Number(Utilities.formatDate(new Date(), FUSO, 'H'));
    // Resumo só na hora certa (8h): se o relógio for ligado à tarde, não manda "Bom dia" fora de hora.
    if (hora !== HORA_RESUMO || props.getProperty('resumoEm') === hojeTxt) return;
    const partes = [];
    dados.pessoas.forEach(function (p) {
      if (!chats[p.id] && !chats._grupo) return;
      const minhas = dados.tarefas.filter(function (t) { return (t.para || []).indexOf(p.id) >= 0; });
      const naoViu = minhas.filter(function (t) { return (t.vistos || []).indexOf(p.id) < 0; });
      const hoje = minhas.filter(function (t) {
        if (naoViu.indexOf(t) >= 0) return false;
        if (ehRotina(t)) return ocorreEm(t, hojeTxt) && !feitoNo(t, hojeTxt);
        return t.data && (t.soLembrete ? t.data === hojeTxt : t.data <= hojeTxt);
      });
      if (!naoViu.length && !hoje.length) return;
      const item = function (t) { return '• ' + html(t.titulo) + ' (' + (ehRotina(t) && ocorreEm(t, hojeTxt) ? 'hoje' + (horarioTxt(t) ? ', ' + horarioTxt(t) : '') : quando(t)) + ')'; };
      if (chats._grupo) {
        let parte = '<b>' + html(p.nome.split(' ')[0]) + '</b>';
        if (naoViu.length) parte += '\n👀 Ainda não viu:\n' + naoViu.map(item).join('\n');
        if (hoje.length) parte += '\n📌 Para hoje / atrasadas:\n' + hoje.map(item).join('\n');
        partes.push(parte);
        return;
      }
      let texto = '🐼 <b>Bom dia, ' + html(p.nome.split(' ')[0]) + '!</b>';
      if (naoViu.length) texto += '\n\n👀 <b>Ainda não vistas:</b>\n' + naoViu.map(item).join('\n');
      if (hoje.length) texto += '\n\n📌 <b>Para hoje / atrasadas:</b>\n' + hoje.map(item).join('\n');
      if (naoViu.length) texto += '\n\nToque em "👀 Vi" no app para parar os avisos.';
      if (dados.site) texto += '\n' + html(dados.site);
      mandar(chats[p.id], texto);
    });
    if (chats._grupo && partes.length) {
      mandar(chats._grupo, '🐼 <b>Bom dia, casal!</b>\n\n' + partes.join('\n\n') + '\n\nToquem em "👀 Vi" no app para parar os avisos.' + (dados.site ? '\n' + html(dados.site) : ''));
    }
    props.setProperty('resumoEm', hojeTxt);
  } finally { trava.releaseLock(); }
}

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function dataBr(iso) { const p = html(iso).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
// Horários só no formato 00:00 (eles vão dentro do HTML das mensagens do Telegram).
function horaOk(h) { return /^\d{1,2}:\d{2}$/.test(String(h || '')) ? String(h) : ''; }
function horariosDe(t) {
  return [{ hora: t.hora, horaFim: t.horaFim }].concat(Array.isArray(t.mais) ? t.mais : [])
    .map(function (h) { return { hora: horaOk(h && h.hora), horaFim: horaOk(h && h.horaFim) }; }).filter(function (h) { return h.hora; });
}
function horarioTxt(t) {
  const hs = horariosDe(t); if (!hs.length) return '';
  return hs.map(function (h) { return h.horaFim ? (hs.length > 1 ? h.hora + '–' + h.horaFim : 'das ' + h.hora + ' às ' + h.horaFim) : (hs.length > 1 ? h.hora : 'às ' + h.hora); }).join(' e ');
}
function ehRotina(t) { return t.repete && t.repete !== 'nao'; }
// Quando é a tarefa: dia e horário, ou a regra da rotina.
function quando(t) {
  if (!t.data) return 'sem data';
  const h = horarioTxt(t);
  if (!ehRotina(t)) return dataBr(t.data) + (h ? ', ' + h : '');
  const q = t.repete === 'diaria' ? 'todo dia' : t.repete === 'semanal' ? 'toda ' + (t.dias || []).map(function (d) { return SEMANA[d]; }).join(', ')
    : 'todo dia ' + Number(t.data.slice(8)) + ' do mês';
  return q + (h ? ', ' + h : '') + (t.ate ? ' (até ' + dataBr(t.ate) + ')' : '');
}
function ocorreEm(t, iso) {
  if (!t.data || iso < t.data) return false;
  if (!ehRotina(t)) return iso === t.data;
  if (t.ate && iso > t.ate) return false;
  if (t.repete === 'diaria') return true;
  if (t.repete === 'semanal') return (t.dias || []).indexOf(new Date(iso + 'T12:00:00Z').getUTCDay()) >= 0;
  if (t.repete === 'mensal') {
    const p = iso.split('-').map(Number), ultimo = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
    return p[2] === Math.min(Number(t.data.slice(8)), ultimo);
  }
  return false;
}
function feitoNo(t, iso) { return ehRotina(t) && (t.feitos || []).indexOf(iso) >= 0; }
function maisMinutos(hora, min) {
  const p = hora.split(':').map(Number), tot = Math.min(23 * 60 + 59, p[0] * 60 + p[1] + min);
  return ('0' + Math.floor(tot / 60)).slice(-2) + ':' + ('0' + (tot % 60)).slice(-2);
}
function minutos(hora) { const p = hora.split(':').map(Number); return p[0] * 60 + p[1]; }

// Lembretes na hora: no começo de cada período e, se ninguém marcar como feito, no fim do último
// período (ou 1 hora depois da hora, quando não há fim). "Só lembrete" não cobra o feito.
// Só lembra do que é recente (até 1 hora de atraso), para não mandar um monte de uma vez.
function lembrarNaHora(dados, chats) {
  const props = PropertiesService.getScriptProperties();
  const agora = new Date(), hojeTxt = Utilities.formatDate(agora, FUSO, 'yyyy-MM-dd'), hm = Utilities.formatDate(agora, FUSO, 'HH:mm');
  const ja = JSON.parse(props.getProperty('lembretes') || '{}'), novo = {};
  Object.keys(ja).forEach(function (k) { if (k.indexOf('|' + hojeTxt + '|') >= 0) novo[k] = ja[k]; });
  const pessoas = {}; dados.pessoas.forEach(function (p) { pessoas[p.id] = p; });
  const destinos = function (t) {
    if (chats._grupo) return [chats._grupo];
    return (t.para || []).map(function (pid) { return chats[pid]; }).filter(Boolean);
  };
  const para = function (t) { return (t.para || []).map(function (pid) { return pessoas[pid] ? html(pessoas[pid].nome.split(' ')[0]) : ''; }).filter(Boolean).join(' e '); };
  const enviar = function (t, chave, texto) {
    if (novo[chave]) return;
    destinos(t).forEach(function (c) { mandar(c, texto); });
    novo[chave] = agora.toISOString();
  };
  dados.tarefas.forEach(function (t) {
    if (!ocorreEm(t, hojeTxt) || feitoNo(t, hojeTxt)) return;
    const hs = horariosDe(t); if (!hs.length) return;
    const quem = chats._grupo && para(t) ? '\n👤 ' + para(t) : '';
    hs.forEach(function (h) {
      const atraso = minutos(hm) - minutos(h.hora);
      if (atraso >= 0 && atraso <= 60) {
        enviar(t, t.id + '|' + hojeTxt + '|' + h.hora, '⏰ <b>Agora:</b> ' + html(t.titulo) + '\n🕒 ' + (h.horaFim ? h.hora + ' às ' + h.horaFim : h.hora) + quem +
          (t.soLembrete ? '' : '\n\nQuando fizer, marque no app ✅'));
      }
    });
    if (t.soLembrete) return;
    const ult = hs[hs.length - 1], fim = ult.horaFim || maisMinutos(ult.hora, 60);
    const atrasoFim = minutos(hm) - minutos(fim);
    if (atrasoFim >= 0 && atrasoFim <= 120) {
      enviar(t, t.id + '|' + hojeTxt + '|fim', '⚠️ <b>Ainda não marcado como feito:</b> ' + html(t.titulo) + ' (' + horarioTxt(t) + ')' + quem +
        (dados.site ? '\n' + html(dados.site) : ''));
    }
  });
  props.setProperty('lembretes', JSON.stringify(novo));
}

function mandar(chat, texto) {
  try {
    let j = telegram('sendMessage', { chat_id: chat, text: texto, parse_mode: 'HTML', disable_web_page_preview: true });
    const novoId = j.parameters && j.parameters.migrate_to_chat_id;
    if (!j.ok && novoId) {
      // O grupo virou supergrupo e ganhou outro número: atualiza e tenta de novo.
      const props = PropertiesService.getScriptProperties();
      const chats = JSON.parse(props.getProperty('tgChats') || '{}');
      Object.keys(chats).forEach(function (k) { if (chats[k] === chat) chats[k] = novoId; });
      props.setProperty('tgChats', JSON.stringify(chats));
      j = telegram('sendMessage', { chat_id: novoId, text: texto, parse_mode: 'HTML', disable_web_page_preview: true });
    }
    return { enviado: !!j.ok, resposta: j.ok ? '' : (j.description || 'erro') };
  } catch (e) {
    return { enviado: false, resposta: String((e && e.message) || e) };
  }
}

function testeAviso(p) {
  if (!temToken()) return { ok: true, enviado: false, resposta: 'Falta colocar o token do robô em TELEGRAM_TOKEN.' };
  let chats = {};
  const trava = LockService.getScriptLock();
  try { trava.waitLock(20000); chats = lerTelegram(); } catch (e) { return { ok: true, enviado: false, resposta: String(e.message || e) }; }
  finally { try { trava.releaseLock(); } catch (e) { /* sem trava */ } }
  if (p.id === '_grupo') {
    if (!chats._grupo) return { ok: true, enviado: false, resposta: 'O robô ainda não foi colocado no grupo.' };
    const rg = mandar(chats._grupo, '🐼 Oi, casal! Os avisos do calendário do Meu Controle estão funcionando neste grupo. ✅');
    return { ok: true, enviado: rg.enviado, resposta: rg.resposta };
  }
  if (!chats[p.id]) return { ok: true, enviado: false, resposta: 'Essa pessoa ainda não tocou em "Iniciar" no robô.' };
  const r = mandar(chats[p.id], '🐼 Oi, ' + html(String(p.nome || '').split(' ')[0]) + '! Os avisos do calendário do Meu Controle estão funcionando. ✅');
  return { ok: true, enviado: r.enviado, resposta: r.resposta };
}

// Guarda um objeto grande nas Propriedades do script (cada propriedade aceita ~9 mil caracteres).
function guardarGrande(nome, obj) {
  const props = PropertiesService.getScriptProperties();
  const txt = JSON.stringify(obj), partes = [];
  for (let i = 0; i < txt.length; i += 8000) partes.push(txt.slice(i, i + 8000));
  const antes = Number(props.getProperty(nome + '_n') || 0);
  const novo = {}; partes.forEach(function (p, i) { novo[nome + '_' + i] = p; });
  novo[nome + '_n'] = String(partes.length);
  props.setProperties(novo);
  for (let i = partes.length; i < antes; i++) props.deleteProperty(nome + '_' + i);
}
function lerGrande(nome) {
  const props = PropertiesService.getScriptProperties();
  const n = Number(props.getProperty(nome + '_n') || 0);
  if (!n) return null;
  let txt = '';
  for (let i = 0; i < n; i++) txt += props.getProperty(nome + '_' + i) || '';
  try { return JSON.parse(txt); } catch (e) { return null; }
}

// Rode no editor (escolha "instalarAvisos" e clique em Executar): cria o relógio que roda a cada 5 minutos.
function instalarAvisos() {
  ScriptApp.getProjectTriggers().forEach(function (g) { if (g.getHandlerFunction() === 'avisosDeHora') ScriptApp.deleteTrigger(g); });
  ScriptApp.newTrigger('avisosDeHora').timeBased().everyMinutes(5).create();
  Logger.log('Pronto: o relógio dos avisos foi criado (roda a cada 5 minutos: lembretes na hora e resumo às ' + HORA_RESUMO + 'h).');
}

// Diagnóstico do Telegram: escolha "testarTelegram" e clique em Executar; o resultado aparece no registro.
function testarTelegram() {
  if (!temToken()) { Logger.log('Falta colar o token do @BotFather em TELEGRAM_TOKEN.'); return; }
  PropertiesService.getScriptProperties().deleteProperty('tgBot');
  Logger.log(JSON.stringify(estadoTelegram()));
}

/* ---------- ✨ IA (Google Gemini) ----------
   O app manda a instrução (formato esperado, categorias, pessoas), o texto e, se houver, uma foto/PDF em base64.
   A resposta é o JSON da IA, como texto; o app confere e abre as janelas preenchidas. Nada é guardado aqui. */
function temChaveIA() { return GEMINI_KEY && GEMINI_KEY.indexOf('COLE_AQUI') < 0; }
function perguntarIA(p) {
  if (!temChaveIA()) return { ok: false, erro: 'Falta colar a chave do Gemini em GEMINI_KEY no Apps Script (CONFIGURAR.md).' };
  const partes = [];
  if (p.texto) partes.push({ text: String(p.texto).slice(0, 8000) });
  if (p.arquivo && p.arquivo.dados && /^(image\/|application\/pdf)/.test(p.arquivo.tipo || '')) {
    partes.push({ inline_data: { mime_type: p.arquivo.tipo, data: p.arquivo.dados } });
  }
  if (!partes.length) return { ok: false, erro: 'Escreva algo ou escolha uma foto/PDF.' };
  const corpo = {
    system_instruction: { parts: [{ text: String(p.instrucao || '').slice(0, 20000) }] },
    contents: [{ role: 'user', parts: partes }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
  };
  // Ordem: os da configuração e, de reserva, versões fixas do Flash (um modelo que não existir mais só responde 404 e passa ao próximo).
  // 503 ("high demand") e 500 são sobrecarga passageira do Google: tenta o próximo modelo e, se todos estiverem assim, mais uma volta após 2 s.
  const modelos = GEMINI_MODELOS.concat(['gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter(function (m) { return GEMINI_MODELOS.indexOf(m) < 0; }));
  let ultimo = '', so5xx = true;
  for (let volta = 0; volta < 2; volta++) {
    if (volta) { if (!so5xx) break; Utilities.sleep(2000); }
    so5xx = true;
    for (let i = 0; i < modelos.length; i++) {
      const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelos[i] + ':generateContent', {
        method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': GEMINI_KEY },
        payload: JSON.stringify(corpo), muteHttpExceptions: true,
      });
      const cod = r.getResponseCode();
      let j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) { /* resposta sem JSON */ }
      if (cod === 200) {
        const cand = (j.candidates || [])[0] || {};
        const texto = ((cand.content || {}).parts || []).filter(function (x) { return !x.thought; }).map(function (x) { return x.text || ''; }).join('');
        if (!texto) return { ok: false, erro: 'A IA não respondeu (' + (cand.finishReason || (j.promptFeedback || {}).blockReason || 'resposta vazia') + '). Tente de novo.' };
        return { ok: true, resposta: texto, modelo: modelos[i] };
      }
      if (cod === 404) continue;   // modelo que não existe (mais): não conta como erro
      ultimo = cod + ' ' + String((j.error || {}).message || '').slice(0, 200);
      if (cod < 500) so5xx = false;
      if (cod === 400 || cod === 401 || cod === 403) return erroIA(ultimo);   // chave ou pedido errado: outro modelo não resolve
    }
  }
  return erroIA(ultimo);
}
function erroIA(ultimo) {
  if (/^429/.test(ultimo)) return { ok: false, erro: 'A IA chegou no limite grátis por agora. Espere um minuto (ou até amanhã, se for o limite do dia) e tente de novo.' };
  if (/^5\d\d/.test(ultimo)) return { ok: false, erro: 'Os servidores do Gemini estão sobrecarregados agora (não é problema do app nem da sua chave). Tente de novo em alguns minutos.' };
  if (/^(400|401|403)/.test(ultimo) && /api key|API_KEY|permission/i.test(ultimo)) return { ok: false, erro: 'O Google recusou a chave do Gemini. Confira GEMINI_KEY no Apps Script. (' + ultimo + ')' };
  return { ok: false, erro: 'O Gemini recusou o pedido: ' + (ultimo || 'nenhum modelo disponível') };
}

// Para testar no editor: escolha "testarIA" e clique em Executar; o resultado aparece no registro.
function testarIA() {
  Logger.log(JSON.stringify(perguntarIA({ instrucao: 'Responda só JSON: {"lancamentos":[{"desc":"","valor":0,"data":"AAAA-MM-DD"}]}', texto: 'gastei 45,90 no mercado hoje' })));
}

/* ---------- 🏦 Pluggy (Open Finance) ----------
   Só leitura: lista as contas dos itens em PLUGGY_ITENS e as transações de uma conta num período.
   API: POST /auth (clientId + clientSecret → apiKey), GET /items/{id}, GET /accounts?itemId=,
   GET /v2/transactions?accountId=&dateFrom=&dateTo= (páginas pelo cursor "next"). Nada é guardado aqui
   além da apiKey temporária (cache de 1 hora). */
const PLUGGY_API = 'https://api.pluggy.ai';
function temPluggy() {
  return [PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET].every(function (x) { return x && x.indexOf('COLE_AQUI') < 0; }) &&
    PLUGGY_ITENS.filter(function (x) { return x && x.indexOf('COLE_AQUI') < 0; }).length > 0;
}
function pluggy(p) {
  if (!temPluggy()) return { ok: false, erro: 'Falta configurar a Pluggy no Apps Script: PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITENS (CONFIGURAR.md).' };
  try {
    if (p.tipo === 'contas') return pluggyContas();
    if (p.tipo === 'transacoes') return pluggyTransacoes(p);
    return { ok: false, erro: 'acao-desconhecida' };
  } catch (e) {
    return { ok: false, erro: String((e && e.message) || e) };
  }
}
function chavePluggy(nova) {
  const cache = CacheService.getScriptCache();
  if (!nova) { const k = cache.get('pluggyKey'); if (k) return k; }
  const r = UrlFetchApp.fetch(PLUGGY_API + '/auth', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ clientId: PLUGGY_CLIENT_ID, clientSecret: PLUGGY_CLIENT_SECRET }),
  });
  let j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) { /* sem JSON */ }
  if (r.getResponseCode() !== 200 || !j.apiKey) throw new Error('A Pluggy recusou o Client ID / Client Secret (' + r.getResponseCode() + ' ' + (j.message || '') + '). Confira no Apps Script.');
  cache.put('pluggyKey', j.apiKey, 3600);
  return j.apiKey;
}
function pluggyGet(caminho) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r = UrlFetchApp.fetch(PLUGGY_API + '/' + caminho, { headers: { 'X-API-KEY': chavePluggy(tentativa > 0) }, muteHttpExceptions: true });
    const cod = r.getResponseCode();
    if (cod === 401 && tentativa === 0) continue;   // chave vencida: pega outra
    let j = {}; try { j = JSON.parse(r.getContentText()); } catch (e) { /* sem JSON */ }
    if (cod !== 200) throw new Error('A Pluggy respondeu ' + cod + ' em ' + caminho.split('?')[0] + ': ' + (j.message || r.getContentText().slice(0, 150)));
    return j;
  }
}
function itensPluggy() { return PLUGGY_ITENS.filter(function (x) { return x && x.indexOf('COLE_AQUI') < 0; }); }
function contasDoItem(id) {
  return (pluggyGet('accounts?itemId=' + encodeURIComponent(id)).results || []).map(function (a) {
    const cd = a.creditData, bd = a.bankData || {};
    const dia = function (d) { return d ? String(d).slice(0, 10) : ''; };
    return { id: a.id, itemId: a.itemId, tipo: a.type, subtipo: a.subtype, nome: a.name, apelido: a.marketingName || '',
      numero: a.number || '', saldo: a.balance, dono: a.owner || '', moeda: a.currencyCode,
      investidoAuto: typeof bd.automaticallyInvestedBalance === 'number' ? bd.automaticallyInvestedBalance : null,
      reservas: (bd.reservedBalances || []).map(function (r) {
        return { id: r.identification, nome: r.name || 'Caixinha', valor: (r.availableAmounts || []).reduce(function (t, x) { return t + (Number(x.amount) || 0); }, 0) };
      }),
      credito: cd ? { limite: cd.creditLimit, disponivel: cd.availableCreditLimit, vencimento: dia(cd.balanceDueDate), fechamento: dia(cd.balanceCloseDate),
        minimo: cd.minimumPayment, bandeira: cd.brand || '', nivel: cd.level || '' } : null };
  });
}
// Faturas do cartão (as 3 mais recentes pelo vencimento).
function faturasDaConta(id) {
  try {
    return (pluggyGet('bills?accountId=' + encodeURIComponent(id)).results || []).map(function (b) {
      return { id: b.id, vencimento: String(b.dueDate || '').slice(0, 10), fechamento: String(b.billClosingDate || '').slice(0, 10), total: b.totalAmount, minimo: b.minimumPaymentAmount };
    }).sort(function (x, y) { return x.vencimento < y.vencimento ? 1 : -1; }).slice(0, 3);
  } catch (e) { return []; }
}
function investimentosDoItem(id) {
  try {
    return (pluggyGet('investments?itemId=' + encodeURIComponent(id) + '&pageSize=500').results || []).map(function (v) {
      return { id: v.id, itemId: v.itemId, nome: v.name || v.type, tipo: v.type, subtipo: v.subtype || '', saldo: v.balance, rentabilidade: v.lastTwelveMonthsRate, vencimento: String(v.dueDate || '').slice(0, 10) };
    });
  } catch (e) { return []; }
}
function pluggyContas() {
  const itens = [], contas = [], investimentos = [];
  itensPluggy().forEach(function (id) {
    try {
      const it = pluggyGet('items/' + encodeURIComponent(id));
      itens.push({ id: id, conector: (it.connector || {}).name || '', status: it.status, atualizado: it.lastUpdatedAt || '',
        erro: it.error ? (it.error.message || it.error.code || '') : '' });
      contasDoItem(id).forEach(function (c) { if (c.tipo === 'CREDIT') c.faturas = faturasDaConta(c.id); contas.push(c); });
      Array.prototype.push.apply(investimentos, investimentosDoItem(id));
    } catch (e) {
      itens.push({ id: id, conector: '', status: 'ERRO', atualizado: '', erro: String(e.message || e) });
    }
  });
  const props = PropertiesService.getScriptProperties();
  return { ok: true, itens: itens, contas: contas, investimentos: investimentos,
    novas: JSON.parse(props.getProperty('pluggyNovas') || '{}'), novasEm: props.getProperty('pluggyNovasEm') || '' };
}
function pluggyTransacoes(p) {
  const conta = String(p.conta || '');
  // Só contas dos itens configurados aqui.
  const minhas = [];
  itensPluggy().forEach(function (id) { Array.prototype.push.apply(minhas, contasDoItem(id)); });
  if (!minhas.some(function (a) { return a.id === conta; })) return { ok: false, erro: 'Conta não encontrada nos itens da Pluggy configurados.' };
  const data = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : ''; };
  let q = 'v2/transactions?accountId=' + encodeURIComponent(conta) + (data(p.de) ? '&dateFrom=' + p.de : '') + (data(p.ate) ? '&dateTo=' + p.ate : '');
  // Continuação: o app manda de volta o cursor que recebeu ("depois") quando a busca anterior parou no limite de páginas.
  const cursor = /^[\w.%=-]{1,300}$/.test(String(p.depois || '')) ? String(p.depois) : '';
  if (cursor) q += '&after=' + cursor;
  const lista = [];
  let depois = '';
  for (let pag = 0; pag < 25; pag++) {
    const j = pluggyGet(q);
    (j.results || []).forEach(function (t) {
      const pd = t.paymentData || {}, cc = t.creditCardMetadata || {};
      lista.push({ id: t.id, data: t.date, desc: t.description || '', raw: t.descriptionRaw || '', tipo: t.type, valor: t.amount,
        saldo: typeof t.balance === 'number' ? t.balance : null, status: t.status || 'POSTED', ordem: typeof t.order === 'number' ? t.order : null,
        metodo: pd.paymentMethod || '', pagador: (pd.payer || {}).name || '', recebedor: (pd.receiver || {}).name || '',
        docPagador: ((pd.payer || {}).documentNumber || {}).value || '', docRecebedor: ((pd.receiver || {}).documentNumber || {}).value || '',
        loja: (t.merchant || {}).name || (t.merchant || {}).businessName || '', operacao: t.operationType || '',
        compra: cc.purchaseDate || '', parcela: cc.installmentNumber || null, parcelas: cc.totalInstallments || null, quando: cc.transactionDateTime || '',
        categoria: t.category || '', cnae: (t.merchant || {}).cnae || '', ramo: (t.merchant || {}).category || '' });
    });
    const m = j.next && /[?&]after=([^&]+)/.exec(j.next);
    if (!m) { depois = ''; break; }
    depois = m[1];
    q = q.replace(/&after=[^&]*/, '') + '&after=' + m[1];
  }
  // Parou no limite de páginas com mais por vir: devolve o cursor (o app pede o resto) e ainda não marca como visto.
  if (depois) return { ok: true, transacoes: lista, depois: depois };
  // O app levou as transações desta conta até agora: o aviso diário passa a contar só as que chegarem depois.
  if (p.marcar) {
    const props = PropertiesService.getScriptProperties();
    const visto = JSON.parse(props.getProperty('pluggyVisto') || '{}'), novas = JSON.parse(props.getProperty('pluggyNovas') || '{}');
    visto[conta] = new Date().toISOString(); delete novas[conta];
    props.setProperty('pluggyVisto', JSON.stringify(visto)); props.setProperty('pluggyNovas', JSON.stringify(novas));
  }
  return { ok: true, transacoes: lista };
}

/* ---------- aviso diário do banco (Telegram) ----------
   Uma vez por dia (HORA_BANCO), pelo relógio dos avisos: conta as transações que chegaram na Pluggy desde a última
   busca do app (createdAtFrom), avisa fatura vencendo em até 3 dias e limite do cartão acima de 80% (1 vez por mês).
   Vai para o grupo do casal (ou para cada pessoa conectada). */
const HORA_BANCO = 9;
function pluggyDiario(forcar) {
  if (!temPluggy()) return 'Pluggy não configurada.';
  const props = PropertiesService.getScriptProperties();
  const agora = new Date(), hojeTxt = Utilities.formatDate(agora, FUSO, 'yyyy-MM-dd');
  const pend = JSON.parse(props.getProperty('pluggyMsgPend') || 'null');
  if (pend) {
    if (pend.dia !== hojeTxt || !temToken()) props.deleteProperty('pluggyMsgPend');
    else if (destinosCasa(JSON.parse(props.getProperty('tgChats') || '{}')).filter(function (ch) { return mandar(ch, pend.texto).enviado; }).length) props.deleteProperty('pluggyMsgPend');
  }
  if (!forcar && (Number(Utilities.formatDate(agora, FUSO, 'H')) !== HORA_BANCO || props.getProperty('pluggyDiaEm') === hojeTxt)) return '';
  props.setProperty('pluggyDiaEm', hojeTxt);
  const visto = JSON.parse(props.getProperty('pluggyVisto') || '{}'), avisados = JSON.parse(props.getProperty('pluggyAvisados') || '{}');
  const novas = {}, linhas = [], alertas = [];
  const daqui3 = Utilities.formatDate(new Date(agora.getTime() + 3 * 864e5), FUSO, 'yyyy-MM-dd'), mes = hojeTxt.slice(0, 7);
  const brl = function (v) { return 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  itensPluggy().forEach(function (id) {
    let contas = [];
    try { contas = contasDoItem(id); } catch (e) { alertas.push('⚠️ Conexão com o banco com erro: ' + html(String(e.message || e).slice(0, 120))); return; }
    contas.forEach(function (c) {
      const nome = c.apelido || c.nome || 'Conta';
      if (!visto[c.id]) { visto[c.id] = agora.toISOString(); }
      else {
        let n = 0, q = 'v2/transactions?accountId=' + encodeURIComponent(c.id) + '&createdAtFrom=' + encodeURIComponent(visto[c.id]);
        for (let pag = 0; pag < 10; pag++) {
          const j = pluggyGet(q);
          n += (j.results || []).filter(function (t) { return t.status !== 'PENDING'; }).length;
          const m = j.next && /[?&]after=([^&]+)/.exec(j.next);
          if (!m) break;
          q = q.replace(/&after=[^&]*/, '') + '&after=' + m[1];
        }
        if (n) { novas[c.id] = { n: n, nome: nome }; linhas.push('• ' + html(nome) + ': ' + n); }
      }
      if (c.tipo !== 'CREDIT' || !c.credito) return;
      const fat = faturasDaConta(c.id).filter(function (f) { return f.vencimento >= hojeTxt && f.vencimento <= daqui3; })[0];
      if (fat && !avisados['fat:' + c.id + ':' + fat.vencimento]) {
        avisados['fat:' + c.id + ':' + fat.vencimento] = hojeTxt;
        alertas.push('💳 Fatura do <b>' + html(nome) + '</b> de ' + brl(fat.total) + ' vence ' + (fat.vencimento === hojeTxt ? '<b>hoje</b>' : 'em ' + dataBr(fat.vencimento)) + '.');
      }
      const lim = c.credito.limite, disp = c.credito.disponivel;
      if (lim && typeof disp === 'number' && (lim - disp) / lim >= 0.8 && !avisados['lim:' + c.id + ':' + mes]) {
        avisados['lim:' + c.id + ':' + mes] = hojeTxt;
        alertas.push('🚨 O cartão <b>' + html(nome) + '</b> já usou ' + Math.round((lim - disp) / lim * 100) + '% do limite (sobram ' + brl(disp) + ').');
      }
    });
  });
  // Guarda só os avisos dos últimos 60 dias.
  const limite = Utilities.formatDate(new Date(agora.getTime() - 60 * 864e5), FUSO, 'yyyy-MM-dd');
  Object.keys(avisados).forEach(function (k) { if (avisados[k] < limite) delete avisados[k]; });
  props.setProperty('pluggyVisto', JSON.stringify(visto)); props.setProperty('pluggyAvisados', JSON.stringify(avisados));
  props.setProperty('pluggyNovas', JSON.stringify(novas)); props.setProperty('pluggyNovasEm', agora.toISOString());
  const total = Object.keys(novas).reduce(function (t, k) { return t + novas[k].n; }, 0);
  const partes = [];
  if (total) partes.push('🏦 <b>' + total + (total === 1 ? ' transação nova' : ' transações novas') + ' no banco</b> :\n' + linhas.join('\n') + '\nEntram sozinhas no app quando alguém abrir (Finanças).');
  Array.prototype.push.apply(partes, alertas);
  if (!partes.length || !temToken()) return partes.join('\n\n') || 'Nada novo.';
  const destinos = destinosCasa(JSON.parse(props.getProperty('tgChats') || '{}'));
  const enviou = destinos.filter(function (ch) { return mandar(ch, partes.join('\n\n')).enviado; }).length;
  // Não conseguiu mandar (ex.: cota do dia esgotada): guarda a mensagem para tentar de novo até o fim do dia.
  if (destinos.length && !enviou) props.setProperty('pluggyMsgPend', JSON.stringify({ dia: hojeTxt, texto: partes.join('\n\n') }));
  return partes.join('\n\n');
}
// Para testar no editor: manda agora o aviso do banco (mesmo fora das 9h).
function testarAvisoBanco() { Logger.log(pluggyDiario(true)); }

// Para testar no editor: escolha "testarPluggy" e clique em Executar; o resultado aparece no registro.
function testarPluggy() {
  const r = pluggy({ tipo: 'contas' });
  Logger.log(JSON.stringify(r.ok ? { itens: r.itens, contas: r.contas.map(function (c) { return c.nome + ' · ' + c.tipo + ' · ' + c.numero; }) } : r));
}

/* ---------- resumo da semana (domingo, HORA_SEMANA) ----------
   O app manda o resumo junto com as tarefas (dados.semana: total, média das 4 semanas anteriores, categorias, maiores gastos,
   previsão do mês e quanto falta guardar nos planos). Só manda se o resumo for recente (o app foi aberto nos últimos 3 dias). */
const HORA_SEMANA = 19;
function resumoDaSemana(forcar) {
  const props = PropertiesService.getScriptProperties();
  const agora = new Date(), hojeTxt = Utilities.formatDate(agora, FUSO, 'yyyy-MM-dd');
  const domingo = Utilities.formatDate(agora, FUSO, 'u') === '7';
  if (!forcar && (!domingo || Number(Utilities.formatDate(agora, FUSO, 'H')) !== HORA_SEMANA || props.getProperty('semanaEm') === hojeTxt)) return '';
  props.setProperty('semanaEm', hojeTxt);
  const dados = lerGrande('tarefas'), s = dados && dados.semana;
  if (!s || !temToken()) return 'Sem resumo (abra o app para atualizar) ou sem Telegram.';
  const tresDias = Utilities.formatDate(new Date(agora.getTime() - 3 * 864e5), FUSO, 'yyyy-MM-dd');
  if (s.ate < tresDias) return 'Resumo antigo: o app não foi aberto nos últimos dias.';
  const brl = function (v) { return 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  const dif = s.media ? Math.round((s.total - s.media) / s.media * 100) : null;
  let t = '🐼 <b>Resumo da semana</b>\n💸 Gastos: <b>' + brl(s.total) + '</b>' + (dif === null ? '' : ' (' + (dif > 0 ? '+' : '') + dif + '% da média de ' + brl(s.media) + ')');
  if ((s.cats || []).length) t += '\n🏷️ ' + s.cats.map(function (c) { return html(c.nome) + ' ' + brl(c.valor); }).join(' · ');
  if ((s.maiores || []).length) t += '\n🔝 Maiores:\n' + s.maiores.map(function (x) { return '• ' + html(x.desc) + ' ' + brl(x.valor); }).join('\n');
  if (typeof s.previsto === 'number') t += '\n📈 Previsão do fim do mês: <b>' + brl(s.previsto) + '</b>';
  if ((s.planos || []).length) t += '\n🎯 Falta guardar este mês: ' + s.planos.map(function (p) { return html(p.nome) + ' ' + brl(p.falta); }).join(' · ');
  const destinos = destinosCasa(JSON.parse(props.getProperty('tgChats') || '{}'));
  const enviou = destinos.filter(function (ch) { return mandar(ch, t).enviado; }).length;
  // Não conseguiu mandar (ex.: cota do dia esgotada): libera para tentar de novo no próximo giro do relógio (ainda às 19h).
  if (destinos.length && !enviou) props.deleteProperty('semanaEm');
  return t;
}
// Para testar no editor: manda o resumo agora (mesmo fora de domingo).
function testarResumoSemana() { Logger.log(resumoDaSemana(true)); }

/* ---------- 💾 Backup semanal no Google Drive ----------
   O app manda o backup (o mesmo .json do botão "Baixar backup") 1 vez por semana; fica na pasta "Meu Controle - backups"
   do Drive de quem publicou a ponte. Um arquivo por semana (o da mesma semana é substituído) e só os 8 mais novos. */
const PASTA_BACKUP = 'Meu Controle - backups';
function guardarBackup(p) {
  const dados = String(p.dados || '');
  if (!dados || dados.length > 20 * 1024 * 1024) return { ok: false, erro: 'Backup vazio ou grande demais.' };
  try { const j = JSON.parse(dados); if (!j || !Array.isArray(j.lancamentos)) return { ok: false, erro: 'Backup em formato estranho.' }; } catch (e) { return { ok: false, erro: 'Backup em formato estranho.' }; }
  const semana = /^\d{4}-S\d{2}$/.test(String(p.semana || '')) ? p.semana : Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
  const trava = LockService.getScriptLock(); trava.waitLock(20000);
  try {
    const it = DriveApp.getFoldersByName(PASTA_BACKUP), pasta = it.hasNext() ? it.next() : DriveApp.createFolder(PASTA_BACKUP);
    const nome = 'backup-meu-controle-' + semana + '.json';
    const velhos = pasta.getFilesByName(nome); while (velhos.hasNext()) velhos.next().setTrashed(true);
    pasta.createFile(nome, dados, 'application/json');
    const todos = []; const fs = pasta.getFiles(); while (fs.hasNext()) { const f = fs.next(); if (/^backup-meu-controle-/.test(f.getName())) todos.push(f); }
    todos.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; }).slice(8).forEach(function (f) { f.setTrashed(true); });
    return { ok: true, arquivo: nome, pasta: pasta.getUrl() };
  } finally { trava.releaseLock(); }
}
// Rode 1 vez no editor (escolha "autorizarDrive" e clique em Executar) para o Google liberar o backup no Drive.
function autorizarDrive() { DriveApp.getRootFolder(); Logger.log('Drive autorizado: o backup semanal já pode ser guardado.'); }
