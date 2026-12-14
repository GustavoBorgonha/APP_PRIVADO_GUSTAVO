// Teste da ponte do Google (apps-script/Codigo.gs) sem internet: serviços do Google e do Telegram simulados.
// Uso: node tests/ponte.js
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
let src = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '..', 'apps-script', 'Codigo.gs'), 'utf8').replace("'COLE_AQUI_O_TOKEN_DO_BOTFATHER'", "'123:abc'").replace("'COLE_AQUI_A_CHAVE_DO_GEMINI'", "'chave-teste'");
const props = {}, cache = {}, fetches = [], enviados = []; let updates = [], getUpdatesN = 0;
const ctx = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, setProperties: o => Object.assign(props, o), getProperties: () => ({ ...props }), getKeys: () => Object.keys(props) }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
  Utilities: { getUuid: () => crypto.randomUUID(), base64Decode: b => [...Buffer.from(b, 'base64')], newBlob: a => ({ getDataAsString: () => Buffer.from(a).toString('utf8') }),
    computeDigest: (_, t) => [...crypto.createHash('sha256').update(t).digest()], base64EncodeWebSafe: a => Buffer.from(a).toString('base64url'), DigestAlgorithm: {},
    formatDate: () => '2026-12-03' },
  UrlFetchApp: { fetch: (url, o) => {
    fetches.push(url.split('?')[0]);
    if (url.includes('getUpdates')) {   // como o Telegram: só a partir do offset e no máximo "limit" (padrão 100)
      const q = JSON.parse(o.payload || '{}'); getUpdatesN++;
      updates = updates.filter(u => !(q.offset > u.update_id));
      const r = updates.slice(0, q.limit || 100);
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: true, result: r }) };
    }
    if (url.includes('sendMessage')) { enviados.push(JSON.parse(o.payload)); return { getResponseCode: () => 200, getContentText: () => '{"ok":true}' }; }
    if (url.includes('getMe')) return { getResponseCode: () => 200, getContentText: () => '{"ok":true,"result":{"username":"RoboTeste"}}' };
    if (url.includes('firestore.googleapis.com')) {
      const tok = (o.headers || {}).Authorization || '';
      const d = JSON.parse(Buffer.from(tok.split('.')[1] || '', 'base64url').toString() || '{}');
      return { getResponseCode: () => (d.email === 'casal@exemplo.com' && tok.endsWith('.assinado') ? 200 : 403), getContentText: () => '{}' };
    }
    return { getResponseCode: () => 400, getContentText: () => '{"error":{"message":"INVALID_ID_TOKEN"}}' };
  } },
  Logger: { log() {} }, console,
};
vm.createContext(ctx); vm.runInContext(src, ctx);
const ok = (c, m) => { if (!c) { console.log('FALHOU: ' + m); process.exitCode = 1; } else console.log('ok — ' + m); };
const jwt = (d, sig = 'y') => 'x.' + Buffer.from(JSON.stringify(d)).toString('base64url') + '.' + sig;
const bom = { aud: 'projetogustavoapp-88b20', iss: 'https://securetoken.google.com/projetogustavoapp-88b20', exp: Date.now() / 1000 + 600, email: 'casal@exemplo.com', email_verified: true };
let n = fetches.length;
['lixo', jwt({ ...bom, aud: 'outro' }), jwt({ ...bom, exp: 1 }), jwt({ ...bom, email_verified: false })].forEach(t => ctx.conferirLogin(t));
ok(fetches.length === n, 'login de lixo, vencido, de outro projeto ou sem e-mail verificado não gasta acesso externo');
ok(ctx.conferirLogin(jwt(bom, 'assinado')).ok === true && fetches.length === n + 1 && fetches[n].includes('firestore'), 'login de quem está na lista do Firebase passa (1 leitura no Firestore)');
ok(ctx.conferirLogin(jwt(bom, 'assinado')).ok === true && fetches.length === n + 1, 'o mesmo login fica guardado (não lê de novo)');
const fora = ctx.conferirLogin(jwt({ ...bom, email: 'estranho@exemplo.com' }, 'assinado'));
ok(!fora.ok && /lista de acesso/.test(fora.motivo), 'e-mail fora da lista do Firebase é recusado');
ok(!ctx.conferirLogin(jwt(bom, 'falsificado')).ok, 'login com assinatura falsa é recusado pelo Firebase');
const uid = 'UidDoCasalDeTeste0000000001';
ok(ctx.conferirLogin(jwt({ ...bom, sub: uid, user_id: uid }, 'assinado')).ok === true, 'login com uid confirmado pelo Firebase passa (uid fica guardado)');
n = fetches.length;
for (let i = 0; i < 70; i++) ctx.conferirLogin(jwt({ ...bom, nonce: i }));
ok(fetches.length === n + 58, 'depois de 60 recusas na hora, para de perguntar ao Firebase (' + (fetches.length - n) + ')');
ok(ctx.conferirLogin(jwt({ ...bom, sub: uid, user_id: uid, nonce: 'depois' }, 'assinado')).ok === true, 'logins falsos de estranhos não trancam quem já entrou antes (limite separado por uid)');
ok(!ctx.conferirLogin(jwt({ ...bom, nonce: 'novo' }, 'assinado')).ok, 'login sem uid conhecido continua barrado depois das 60 recusas');
// Pedidos ao mesmo tempo: a vaga é reservada antes de perguntar ao Firebase (o contador sobe antes da consulta).
Object.keys(cache).filter(k => k.startsWith('loginFalhas')).forEach(k => delete cache[k]);
let noMeio = -1; const buscar = ctx.UrlFetchApp.fetch;
ctx.UrlFetchApp.fetch = (u, o) => { if (u.includes('firestore') && noMeio < 0) noMeio = Number(cache.loginFalhas || 0); return buscar(u, o); };
ctx.conferirLogin(jwt({ ...bom, nonce: 'corrida' }));
ctx.UrlFetchApp.fetch = buscar;
ok(noMeio === 1, 'contador de recusas sobe antes da consulta ao Firebase (pedidos simultâneos não passam do limite)');
const antes = Number(cache.loginFalhas || 0); ctx.conferirLogin(jwt({ ...bom, nonce: 'aceito' }, 'assinado'));
ok(Number(cache.loginFalhas || 0) === antes, 'login aceito devolve a vaga reservada');
// Firebase sem cota (429): quem já entrou antes não perde vaga; estranho continua contando.
Object.keys(cache).filter(k => k.startsWith('loginFalhas')).forEach(k => delete cache[k]);
ctx.UrlFetchApp.fetch = (u, o) => u.includes('firestore') ? { getResponseCode: () => 429, getContentText: () => '{}' } : buscar(u, o);
for (let i = 0; i < 40; i++) ctx.conferirLogin(jwt({ ...bom, sub: uid, user_id: uid, nonce: 'cota' + i }, 'assinado'));
ok(!cache['loginFalhas_' + uid] || Number(cache['loginFalhas_' + uid]) === 0, 'Firebase sem cota (429) não tranca quem já entrou antes');
ctx.conferirLogin(jwt({ ...bom, nonce: 'cota-estranho' }));
ok(Number(cache.loginFalhas || 0) === 1, 'Firebase sem cota: pedido de estranho continua contando no limite');
ctx.UrlFetchApp.fetch = buscar;
Object.keys(cache).filter(k => k.startsWith('loginFalhas')).forEach(k => delete cache[k]);

// Telegram
props.tgChats = JSON.stringify({ p1: 111, lixo: 555 });
props.tarefas = undefined;
const est = vm.runInContext('estadoTelegram({ pessoas: ["p1", "p2"] })', ctx);
ok(est.codigos && /^[a-f0-9]{40}$/.test(est.codigos.p2) && /^[a-f0-9]{40}$/.test(est.codigos._grupo), 'a ponte entrega um código para cada pessoa e para o grupo');
ok(!('lixo' in JSON.parse(props.tgChats)), 'chat de quem não é pessoa do app é esquecido');
const msg = (chat, type, text, id) => ({ update_id: id, message: { chat: { id: chat, type }, text } });
updates = [msg(999, 'private', '/start grupo', 1), msg(999, 'private', '/start p2', 2), msg(999, 'private', '/start ' + est.codigos._grupo, 3), msg(998, 'private', '/start xyz', 4)];
let chats = ctx.lerTelegram();
ok(!chats._grupo && !chats.p2 && !Object.values(chats).includes(999), 'atacante com "/start grupo", id da pessoa ou código do grupo num chat privado não liga nada');
ok(enviados.filter(e => e.chat_id === 999).length === 1, 'responde só 1 vez ao atacante (não gasta cota)');
updates = [msg(-100, 'supergroup', '/start@RoboTeste ' + est.codigos._grupo, 5), msg(222, 'private', '/start ' + est.codigos.p2, 6)];
chats = ctx.lerTelegram();
ok(chats._grupo === -100 && chats.p2 === 222, 'com o código certo, o grupo e a pessoa são ligados');
updates = [msg(777, 'private', '/start ' + est.codigos.p2, 7), msg(-200, 'group', '/start ' + est.codigos._grupo, 8)];
chats = ctx.lerTelegram();
ok(chats._grupo === -100 && chats.p2 === 222, 'código já usado não vale de novo');
const est2 = vm.runInContext('estadoTelegram({ pessoas: ["p1", "p2"] })', ctx);
ok(est2.codigos && !est2.codigos.p1 && !est2.codigos.p2 && !est2.codigos._grupo, 'quem já está ligado não recebe código novo');
// Robô lotado de mensagens: o "/start" de quem é da casa não fica preso atrás de 350 mensagens de estranhos.
const estFila = vm.runInContext('estadoTelegram({ pessoas: ["p1", "p2", "p3"] })', ctx);
const baseF = 1000, offAntes = props.tgOffset; updates = [];
for (let i = 0; i < 350; i++) updates.push(msg(5000 + i, "private", "oi " + i, baseF + i));
updates.push(msg(333, 'private', '/start ' + estFila.codigos.p3, baseF + 350));
getUpdatesN = 0; const env0 = enviados.length;
chats = ctx.lerTelegram();
ok(chats.p3 === 333 && getUpdatesN === 4 && enviados.length - env0 === 1, 'robô lotado (350 mensagens de estranhos): o "/start" da casa entra na mesma rodada (' + getUpdatesN + ' páginas)');
ok(updates.length === 0 || updates.every(u => u.update_id < Number(props.tgOffset)), 'a fila do Telegram é esvaziada até o fim');
props.tgOffset = offAntes;   // volta o ponteiro da fila para os testes seguintes
props.tgCodigos = JSON.stringify({ ['b'.repeat(40)]: { alvo: 'p2', ate: Date.now() + 6e5 } });
updates = [msg(888, 'private', '/start ' + 'b'.repeat(40), 9)];
chats = ctx.lerTelegram();
ok(chats.p2 === 222 && enviados.some(e => e.chat_id === 888 && /Desconecte/.test(e.text)), 'código guardado não troca uma ligação que já existe (precisa desconectar no app)');
const est3 = vm.runInContext('estadoTelegram({ pessoas: ["p1", "p2"], desligar: "p2" })', ctx);
ok(!JSON.parse(props.tgChats).p2 && /^[a-f0-9]{40}$/.test(est3.codigos.p2) && !est3.ligados.includes('p2'), '"Desconectar" tira a ligação e só então entrega um código novo');
const cods = JSON.parse(props.tgCodigos);
ok(Object.values(cods).every(c => c.ate - Date.now() <= 30 * 60 * 1000), 'código do Telegram vale no máximo 30 minutos');
props.tgChats = JSON.stringify({ p1: 111, x: 999 });
vm.runInContext("guardarGrande('tarefas', { pessoas: [{ id: 'p1', nome: 'A' }], tarefas: [] })", ctx);
ok(JSON.stringify(vm.runInContext('destinosCasa(' + props.tgChats + ')', ctx)) === '[111]', 'resumo e aviso do banco vão só para pessoas cadastradas');
ok(vm.runInContext("semFormula('=IMPORTXML(1)')", ctx) === "'=IMPORTXML(1)" && vm.runInContext("semFormula('25/12/2026')", ctx) === '25/12/2026', 'planilha de cidades: texto que vira fórmula ganha um \' na frente');
ok(vm.runInContext("horarioTxt({ hora: '<b>x</b>', mais: [{ hora: '09:00' }] })", ctx) === 'às 09:00', 'horário fora do formato não entra no HTML do Telegram');
// Pluggy: a busca para no limite de páginas e devolve o cursor; só marca como visto quando termina.
ctx.itensPluggy = () => ['it1']; ctx.contasDoItem = () => [{ id: 'acc' }];
let pedidosPl = [], fimEm = 1e9;
ctx.pluggyGet = q => { pedidosPl.push(q); const n = pedidosPl.length; return { results: [{ id: 't' + n, date: '2026-11-01', type: 'DEBIT', amount: -1 }], next: n < fimEm ? 'v2/transactions?accountId=acc&after=c' + n : null }; };
delete props.pluggyVisto;
let rp = ctx.pluggyTransacoes({ conta: 'acc', marcar: true });
ok(rp.ok && rp.transacoes.length === 25 && rp.depois === 'c25' && !props.pluggyVisto, 'Pluggy: no limite de páginas a ponte devolve o cursor e ainda não marca como visto');
fimEm = 27; rp = ctx.pluggyTransacoes({ conta: 'acc', marcar: true, depois: rp.depois });
ok(pedidosPl[25].includes('&after=c25') && !rp.depois && rp.transacoes.length === 2 && props.pluggyVisto && JSON.parse(props.pluggyVisto).acc, 'Pluggy: com o cursor busca o resto e marca como visto só no fim');
ok(ctx.pluggyTransacoes({ conta: 'acc', depois: 'x&accountId=outra' }).ok && pedidosPl[pedidosPl.length - 1].indexOf('outra') < 0, 'Pluggy: cursor estranho é ignorado');
// Gemini sobrecarregado (503): tenta os outros modelos, dá mais uma volta e só então avisa em português.
const gem = []; let respGem = () => 503;
ctx.Utilities.sleep = () => {};
ctx.UrlFetchApp.fetch = (u) => { const m = u.split('/models/')[1].split(':')[0]; gem.push(m); const c = respGem(m, gem.length);
  return { getResponseCode: () => c, getContentText: () => c === 200 ? JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":1}' }] } }] }) : '{"error":{"message":"This model is currently experiencing high demand."}}' }; };
let ri = ctx.perguntarIA({ texto: 'oi' });
ok(!ri.ok && /sobrecarregados/.test(ri.erro) && gem.length === 8, 'Gemini 503: tenta 4 modelos, 2 voltas, e explica que é sobrecarga do Google');
gem.length = 0; respGem = (m) => m === 'gemini-2.5-flash' ? 200 : m === 'gemini-flash-lite-latest' ? 404 : 503;
ri = ctx.perguntarIA({ texto: 'oi' });
ok(ri.ok && ri.modelo === 'gemini-2.5-flash' && gem.length === 3, 'Gemini 503: um modelo de reserva responde');
gem.length = 0; respGem = () => 429;
ri = ctx.perguntarIA({ texto: 'oi' });
ok(!ri.ok && /limite grátis/.test(ri.erro) && gem.length === 4, 'Gemini 429: não dá a segunda volta (limite não passa em 2 s)');
// Chaves guardadas: colar uma vez e, na próxima atualização, o código com COLE_AQUI usa a guardada.
ok(JSON.parse(props.chave_GEMINI_KEY) === 'chave-teste' && JSON.parse(props.chave_TELEGRAM_TOKEN) === '123:abc', 'chaves coladas ficam guardadas nas Propriedades do script');
ok(vm.runInContext("chaveGuardada('GEMINI_KEY', 'COLE_AQUI_A_CHAVE_DO_GEMINI')", ctx) === 'chave-teste' && vm.runInContext("chaveGuardada('PLUGGY_ITENS', ['COLE_AQUI_O_ITEM_ID'])", ctx)[0] === 'COLE_AQUI_O_ITEM_ID',
  'código novo sem chaves usa as guardadas (e o que nunca foi colado continua vazio)');
ok(JSON.parse(vm.runInContext("resposta({ ok: true }).conteudo", Object.assign(ctx, { ContentService: { MimeType: {}, createTextOutput: t => ({ conteudo: t, setMimeType() { return this; } }) } }))).versaoPonte >= 2, 'toda resposta da ponte diz a versão dela');
// Backup no Drive: um arquivo por semana e só os 8 mais novos.
const arquivos = [];
ctx.DriveApp = { getFoldersByName: () => ({ hasNext: () => true, next: () => pasta }), createFolder: () => pasta };
const pasta = { getUrl: () => 'u', createFile: (n, d) => { arquivos.push({ n, d, lixo: false }); },
  getFilesByName: n => { const l = arquivos.filter(a => a.n === n && !a.lixo); return { hasNext: () => l.length > 0, next: () => { const a = l.shift(); return { setTrashed: () => { a.lixo = true; } }; } }; },
  getFiles: () => { const l = arquivos.filter(a => !a.lixo); return { hasNext: () => l.length > 0, next: () => { const a = l.shift(); return { getName: () => a.n, setTrashed: () => { a.lixo = true; } }; } }; } };
for (let i = 1; i <= 10; i++) ctx.guardarBackup({ dados: JSON.stringify({ lancamentos: [i] }), semana: '2026-S' + String(i).padStart(2, '0') });
ctx.guardarBackup({ dados: JSON.stringify({ lancamentos: [99] }), semana: '2026-S10' });
const vivos = arquivos.filter(a => !a.lixo);
ok(vivos.length === 8 && vivos.some(a => a.n.includes('S10') && a.d.includes('99')) && !vivos.some(a => a.n.includes('S01')), 'backup no Drive: 1 por semana (a mesma semana é substituída) e só os 8 mais novos');
ok(!ctx.guardarBackup({ dados: '{"x":1}' }).ok, 'backup em formato estranho é recusado');
if (!process.exitCode) console.log('\nPonte: tudo certo ✅');
