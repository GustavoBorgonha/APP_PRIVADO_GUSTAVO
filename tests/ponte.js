// Teste da ponte do Google (apps-script/Codigo.gs) sem internet: serviços do Google e do Telegram simulados.
// Uso: node tests/ponte.js
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
let src = fs.readFileSync(process.argv[2] || require('path').join(__dirname, '..', 'apps-script', 'Codigo.gs'), 'utf8').replace("'COLE_AQUI_O_TOKEN_DO_BOTFATHER'", "'123:abc'");
const props = {}, cache = {}, fetches = [], enviados = []; let updates = [];
const ctx = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; }, setProperties: o => Object.assign(props, o), getProperties: () => ({ ...props }), getKeys: () => Object.keys(props) }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { getUuid: () => crypto.randomUUID(), base64Decode: b => [...Buffer.from(b, 'base64')], newBlob: a => ({ getDataAsString: () => Buffer.from(a).toString('utf8') }),
    computeDigest: (_, t) => [...crypto.createHash('sha256').update(t).digest()], base64EncodeWebSafe: a => Buffer.from(a).toString('base64url'), DigestAlgorithm: {},
    formatDate: () => '2026-12-03' },
  UrlFetchApp: { fetch: (url, o) => {
    fetches.push(url.split('?')[0]);
    if (url.includes('getUpdates')) { const r = updates; updates = []; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: true, result: r }) }; }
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
n = fetches.length;
for (let i = 0; i < 70; i++) ctx.conferirLogin(jwt({ ...bom, nonce: i }));
ok(fetches.length === n + 58, 'depois de 60 recusas na hora, para de perguntar ao Firebase (' + (fetches.length - n) + ')');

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
props.tgChats = JSON.stringify({ p1: 111, x: 999 });
vm.runInContext("guardarGrande('tarefas', { pessoas: [{ id: 'p1', nome: 'A' }], tarefas: [] })", ctx);
ok(JSON.stringify(vm.runInContext('destinosCasa(' + props.tgChats + ')', ctx)) === '[111]', 'resumo e aviso do banco vão só para pessoas cadastradas');
ok(vm.runInContext("semFormula('=IMPORTXML(1)')", ctx) === "'=IMPORTXML(1)" && vm.runInContext("semFormula('25/12/2026')", ctx) === '25/12/2026', 'planilha de cidades: texto que vira fórmula ganha um \' na frente');
ok(vm.runInContext("horarioTxt({ hora: '<b>x</b>', mais: [{ hora: '09:00' }] })", ctx) === 'às 09:00', 'horário fora do formato não entra no HTML do Telegram');
if (!process.exitCode) console.log('\nPonte: tudo certo ✅');
