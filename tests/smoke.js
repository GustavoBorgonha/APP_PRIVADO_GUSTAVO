// Teste rápido do app num navegador de verdade (Playwright).
// Uso: node tests/smoke.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2','.webmanifest': 'application/manifest+json' };

// A mesma política de segurança (CSP) que o site manda pelo _headers: todo o teste roda com ela.
const CSP = (fs.readFileSync(path.join(RAIZ, '_headers'), 'utf8').match(/Content-Security-Policy:\s*(.+)/) || [])[1];
if (!CSP || !/frame-ancestors 'none'/.test(CSP)) throw new Error('_headers precisa ter Content-Security-Policy com frame-ancestors');
const servidor = http.createServer((req, res) => {
  let arq = path.normalize(decodeURIComponent(req.url.split('?')[0]));
  if (arq.endsWith(path.sep) || arq === '/') arq = '/index.html';
  const caminho = path.join(RAIZ, arq);
  if (!caminho.startsWith(RAIZ) || !fs.existsSync(caminho)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(caminho)] || 'application/octet-stream', 'content-security-policy': CSP });
  fs.createReadStream(caminho).pipe(res);
});

// Firebase simulado em memória, para testar login e sincronização sem internet.
const FIREBASE_FALSO = {
  'firebase-app.js': `export const initializeApp = c => ({ c });`,
  'firebase-auth.js': `
    let cb, user = null; export const getAuth = () => ({});
    export class GoogleAuthProvider {}
    export const onAuthStateChanged = (a, f) => { cb = f; setTimeout(() => f(user), 0); };
    export const signInWithPopup = async () => { user = { displayName: 'Maria Teste', email: window.__email, getIdToken: async () => 'token-teste' }; cb(user); };
    export const signOut = async () => { user = null; cb(null); };
    window.__revogar = () => { user = null; cb(null); };   // o Firebase desconecta sozinho (login revogado)`,
  'firebase-firestore.js': `
    // Banco em memória. window.__seed permite começar com dados de "outro aparelho".
    const seed = window.__seed || {};
    const store = { lancamentos: new Map(seed.lancamentos || []), planos: new Map(seed.planos || []), triagens: new Map(seed.triagens || []), categorias: new Map(seed.categorias || []), agendados: new Map(seed.agendados || []), tarefas: new Map(seed.tarefas || []), pessoas: new Map(seed.pessoas || []), cotacoes: new Map(seed.cotacoes || []), compras: new Map(seed.compras || []) };
    const subs = { lancamentos: [], planos: [], triagens: [], categorias: [], agendados: [], tarefas: [], pessoas: [], cotacoes: [], compras: [] }, docSubs = []; window.__store = store;
    window.__exportar = () => JSON.stringify(Object.fromEntries(Object.entries(store).map(([c, m]) => [c, [...m]])));
    export const initializeFirestore = () => ({}); export const persistentLocalCache = () => ({}); export const persistentMultipleTabManager = () => ({});
    export const collection = (f, c) => c; export const doc = (f, c, id) => ({ c, id });
    const emit = c => subs[c].forEach(s => s({ docs: [...store[c]].map(([id, d]) => ({ id, data: () => structuredClone(d) })) }));
    const emitDocs = () => docSubs.forEach(([r, ok]) => ok({ exists: () => store[r.c].has(r.id), data: () => structuredClone(store[r.c].get(r.id)) }));
    const negado = () => window.__email !== 'ok@gmail.com';
    export const onSnapshot = (ref, ...a) => {
      if (typeof a[0] !== 'function') a.shift();   // onSnapshot(ref, opções, ok, erro)
      const [ok, err] = a;
      if (negado() || (typeof ref !== 'string' && window.__semRegraTriagem)) { setTimeout(() => err({ code: 'permission-denied', message: 'negado' }), 0); return () => {}; }
      if (typeof ref !== 'string') { const s = [ref, ok]; docSubs.push(s); setTimeout(emitDocs, 0); return () => docSubs.splice(docSubs.indexOf(s), 1); }
      subs[ref].push(ok); setTimeout(() => emit(ref), 0); return () => { subs[ref] = subs[ref].filter(s => s !== ok); };
    };
    export const setDoc = async (r, d) => { if (window.__semRegraTriagem) throw { code: 'permission-denied', message: 'negado' }; store[r.c].set(r.id, structuredClone(d)); setTimeout(emitDocs, 0); };
    export const deleteDoc = async r => { if (window.__semRegraTriagem) throw { code: 'permission-denied', message: 'negado' }; store[r.c].delete(r.id); setTimeout(emitDocs, 0); };
    export const writeBatch = () => { const ops = []; return {
      set: (r, d) => ops.push(() => store[r.c].set(r.id, d)), delete: r => ops.push(() => store[r.c].delete(r.id)),
      commit: async () => { ops.forEach(o => o()); setTimeout(() => { emit('lancamentos'); emit('planos'); emit('categorias'); emit('agendados'); emit('tarefas'); emit('pessoas'); emit('cotacoes'); emit('compras'); }, 0); } }; };`,
};

// Escolhe uma categoria no seletor (botão que abre a lista com ícones).
async function escolher(p, alvo, nome) {
  await p.locator(alvo).locator('xpath=..').locator('.seletor-btn').click();
  await p.locator(`.seletor-painel .seletor-op[data-v="${nome}"]`).click();
}

// Telas do menu "⋯ Mais" de Finanças (categorias, conta corrente, revisar, lançamentos futuros).
async function menuFin(p, aba) {
  await p.click('.nav >> text=Finanças');
  await p.click('.menu-mais summary');
  await p.click(`.menu-lista [data-v=${aba}]`);
}
// Telas que ficam no menu "Mais" (Extratos, Configurações…).
async function abrirMais(p, aba) {
  await p.click('.nav >> text=Mais');
  await p.click(`.mais-item[data-v=${aba}]`);
}
function confere(cond, msg) {
  if (!cond) throw new Error('FALHOU: ' + msg);
  console.log('  ok —', msg);
}

async function modoLocal(navegador, url, erros) {
  console.log('Modo local');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('local: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => document.addEventListener('securitypolicyviolation', e => (window.__csp = window.__csp || []).push(e.violatedDirective + ' ' + e.blockedURI)));
  await p.goto(url);
  confere(await p.isVisible('.nav'), 'abre direto, sem login');
  confere(await p.evaluate(() => semFormula('=HYPERLINK("x")') === `'=HYPERLINK("x")` && semFormula('@SOMA(1)')[0] === "'" && semFormula('-120,50') === '-120,50' && semFormula('Mercado') === 'Mercado'),
    'planilha .csv: texto que vira fórmula ganha um \' na frente; números negativos continuam números');
  confere(await p.evaluate(() => !csvCampo('Loja,=HYPERLINK("x")').split(/[,;]/).some(c => /^"?[=+@]/.test(c.trim())) && csvCampo('Uber, -10%') === 'Uber, -10%'),
    'planilha .csv aberta com vírgula como separador: o pedaço depois da vírgula também não vira fórmula');
  // Faxina dos dados que chegam de fora (backup, nuvem, aparelho).
  const faxina = await p.evaluate(() => {
    const d = limparDb(JSON.parse(`{"lancamentos":[
      {"id":"ok1","tipo":"despesa","data":"2026-01-02","hora":"<img src=x onerror=alert(1)>","valor":"12,5x","desc":"<b>x</b>","__proto__":{"poluido":1}},
      {"id":"x\\" onmouseover=alert(1) \\"","tipo":"despesa","data":"2026-01-02","valor":1},
      {"id":"ok2","tipo":"receita","data":"2026-13-99\\"><img>","valor":5,"lancId":"<b>"}],
      "planos":[{"id":"p1","nome":"Viagem","itens":[{"id":"i1","previsto":"abc"}],"roteiro":[{"id":"r1","data":"<svg>","hora":"9:00"}],"diasRoteiro":{"2026-01-01":"Dia 1","<img>":"x"}}],
      "tarefas":[{"id":"t1","titulo":"Remédio","data":"2026-01-01","hora":"08:00","para":["ps-1","<b>"],"vistos":{"ps-1":"2026-01-01T10:00:00.000Z","\\"><img>":"x"}}]}`));
    return { n: d.lancamentos.length, hora: d.lancamentos[0].hora, valor: d.lancamentos[0].valor, desc: d.lancamentos[0].desc, poluido: ({}).poluido,
      data2: d.lancamentos[1].data, lancId: 'lancId' in d.lancamentos[1], previsto: d.planos[0].itens[0].previsto, rotData: d.planos[0].roteiro[0].data,
      rotHora: d.planos[0].roteiro[0].hora, dias: Object.keys(d.planos[0].diasRoteiro), para: d.tarefas[0].para, vistos: Object.keys(d.tarefas[0].vistos),
      outras: d.categorias.length + d.compras.length };
  });
  confere(faxina.n === 2 && faxina.hora === '' && faxina.valor === 0 && faxina.desc === '<b>x</b>' && faxina.poluido === undefined && faxina.data2 === '' &&
    !faxina.lancId && faxina.previsto === 0 && faxina.rotData === '' && faxina.rotHora === '9:00' && faxina.dias.join() === '2026-01-01' &&
    faxina.para.join() === 'ps-1' && faxina.vistos.join() === 'ps-1' && faxina.outras === 0,
    'backup/nuvem: registro com id estranho sai; data, hora e valores fora do formato ficam vazios; nada de __proto__ (' + JSON.stringify(faxina) + ')');

  // Janelas: no computador, clicar fora não fecha; o X fecha.
  await p.click('.ini-rapidas [data-v=despesa]');
  await p.fill('[name=desc]', 'meio digitado');
  await p.mouse.click(5, 5);
  confere(await p.isVisible('#modal[open]') && await p.inputValue('[name=desc]') === 'meio digitado', 'no computador, clicar fora da janela não fecha (nem perde o que foi digitado)');
  await p.click('#modal .modal-x');
  confere(!(await p.isVisible('#modal[open]')), 'toda janela tem o X para fechar');

  await p.click('.ini-rapidas [data-v=despesa]');
  await p.selectOption('#lanc-tipo', 'receita');
  await p.fill('[name=valor]', '8000'); await p.fill('[name=desc]', 'Salário');
  await p.click('dialog >> text=Salvar');
  confere(await p.isVisible('.hero .balao.on') && await p.isVisible('.hero .panda-svg.h-feliz'), 'panda fica feliz com a receita');
  await p.click('.ini-rapidas [data-v=despesa]');
  await p.fill('[name=valor]', '2500'); await p.fill('[name=desc]', 'Aluguel'); await escolher(p, '#lanc-cat', 'Moradia');
  await p.click('dialog >> text=Salvar');
  await p.click('.nav >> text=Início');
  const saldo = await p.textContent('.hero .saldo-val');
  confere(saldo.replace(/\s/g, ' ').includes('5.500,00'), 'saldo do mês = 8000 − 2500');

  // Transferência entre contas aparece no extrato, mas não mexe no saldo.
  await p.click('.ini-rapidas [data-v=despesa]');
  await p.fill('[name=valor]', '1000'); await p.fill('[name=desc]', 'Pix para a outra conta'); await escolher(p, '#lanc-cat', 'Transferência entre contas');
  await p.click('dialog >> text=Salvar');
  await p.click('.nav >> text=Início');
  confere((await p.textContent('.hero .saldo-val')).replace(/\s/g, ' ').includes('5.500,00'), 'transferência entre contas não altera o saldo');
  await p.click('.nav >> text=Finanças');
  confere(await p.isVisible('.mov-val.transf') && (await p.textContent('.hero .chips')).includes('Entre contas'), 'transferência aparece no extrato, separada');
  await p.click('.nav >> text=Início');

  // Categorias: criar com emoji, usar, renomear (atualiza lançamentos), emoji próprio e excluir.
  await p.click('.nav >> text=Finanças');
  await menuFin(p, 'categorias');
  await p.fill('#cat-busca', 'merc');
  confere(await p.locator('.cat-card:visible').count() === 1 && await p.isVisible('.cat-card:has-text("Mercado")'), 'pesquisa de categorias filtra enquanto digita');
  await p.fill('#cat-busca', 'xyzw');
  confere(await p.isVisible('.cat-nada'), 'pesquisa sem resultado oferece criar a categoria');
  await p.fill('#cat-busca', '');
  await p.click('[data-a=novaCat]');
  await p.fill('dialog [name=nome]', 'Pets');
  await p.click('dialog .emo[data-v="🐶"]');
  confere((await p.textContent('#cat-prev')).includes('🐶'), 'categoria: escolher emoji mostra na prévia');
  await p.click('dialog >> text=Salvar');
  confere(await p.isVisible('.cat-card:has-text("Pets")'), 'categoria nova aparece na tela de categorias');
  await p.click('.nav >> text=Finanças');
  await p.click('text=+ Lançamento');
  await p.fill('[name=valor]', '80'); await p.fill('[name=desc]', 'Ração'); await escolher(p, '#lanc-cat', 'Pets');
  await p.click('dialog >> text=Salvar');
  confere((await p.textContent('.mov:has-text("Ração") .mov-ic')).includes('🐶'), 'lançamento usa a categoria nova, com o ícone');
  await menuFin(p, 'categorias');
  await p.click('.cat-card:has-text("Pets")');
  await p.fill('dialog [name=nome]', 'Bichos');
  await p.fill('dialog [name=emojiProprio]', '🦜');
  confere((await p.textContent('#cat-prev')).includes('🦜'), 'categoria: emoji próprio digitado vira o ícone');
  await p.click('dialog >> text=Salvar');
  const dadosCat = await p.evaluate(() => JSON.parse(localStorage.getItem('apg-dados-v1')));
  confere(dadosCat.lancamentos.find(l => l.desc === 'Ração').categoria === 'Bichos' && dadosCat.categorias.some(c => c.nome === 'Bichos' && c.emoji === '🦜'),
    'renomear categoria atualiza os lançamentos e guarda o emoji próprio');
  await p.click('.cat-card:has-text("Bichos")');
  await p.click('dialog [data-a=excluirCat]');
  const depoisCat = await p.evaluate(() => JSON.parse(localStorage.getItem('apg-dados-v1')));
  confere(depoisCat.lancamentos.find(l => l.desc === 'Ração').categoria === 'Outros' && !(await p.isVisible('.cat-card:has-text("Bichos")')),
    'excluir categoria passa os lançamentos para Outros');
  // Mover em massa: categoria digitada antes (sem cadastro) vai inteira para outra.
  await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('apg-dados-v1'));
    ['a', 'b'].forEach(x => d.lancamentos.push({ id: 'velho' + x, tipo: 'despesa', desc: 'Fatura ' + x, categoria: 'fat', valor: 10, data: '2026-01-1' + (x === 'a' ? 0 : 1), fixo: false }));
    localStorage.setItem('apg-dados-v1', JSON.stringify(d));
  });
  await p.reload();
  await menuFin(p, 'categorias');
  await p.click('.cat-card.solta:has-text("fat")');
  await escolher(p, '#mover-para', 'Cartão de crédito');
  await p.click('dialog [data-a=moverLancs]');
  const movidos = await p.evaluate(() => JSON.parse(localStorage.getItem('apg-dados-v1')).lancamentos.filter(l => l.id.startsWith('velho')).map(l => l.categoria));
  confere(movidos.length === 2 && movidos.every(c => c === 'Cartão de crédito') && !(await p.isVisible('.cat-card.solta:has-text("fat")')),
    'mover em massa leva todos os lançamentos para a outra categoria');
  await p.click('.nav >> text=Início');

  await p.click('.nav >> text=Planos'); await p.click('[data-a=novoPlano]:not([data-v])');
  await p.selectOption('[name=tipo]', 'casamento');
  await p.fill('[name=nome]', 'Nosso casamento'); await p.fill('[name=meta]', '60000');
  await p.click('dialog >> text=Salvar');
  await p.fill('form[data-f=addAporte] [name=valor]', '1500'); await p.click('form[data-f=addAporte] button');
  confere((await p.textContent('.grid .card:nth-child(2) .val')).includes('1.500,00'), 'plano registra dinheiro guardado');
  confere(await p.locator('.tarefa').count() > 3, 'plano de casamento vem com tarefas sugeridas');

  await p.reload();
  await p.click('.nav >> text=Planos');
  confere(await p.isVisible('text=Nosso casamento'), 'dados continuam após recarregar a página');

  // Colar plano pronto (texto JSON com custos, guardado, tarefas e lançamento futuro).
  await p.click('[data-a=colarPlano]');
  await p.fill('#modal textarea[name=texto]', '```json\n' + JSON.stringify({ plano: { tipo: 'viagem', nome: 'Viagem colada', dataAlvo: '2027-01-10',
    itens: [{ desc: 'Hotel', previsto: 1200 }, { desc: 'Passagens', previsto: '800,50', pago: 100 }], aportes: [{ valor: 300, data: '2026-11-01', obs: 'Começo' }],
    tarefas: ['Reservar hotel', { texto: 'Escolher datas', feito: true }], notas: 'Anotação colada' },
    agendados: [{ desc: 'Sinal do hotel', valor: 250, inicio: '2026-12-01' }] }) + '\n```');
  await p.click('#modal button.pri');
  await p.waitForSelector('text=Viagem colada');
  confere((await p.textContent('.grid .card:nth-child(1) .val')).includes('2.000,50') && (await p.textContent('.grid .card:nth-child(2) .val')).includes('300,00'),
    'colar plano cria custos e dinheiro guardado');
  confere(await p.locator('.tarefa').count() === 2 && await p.locator('.tarefa.feita').count() === 1 && (await p.inputValue('textarea[data-c=notas]')) === 'Anotação colada',
    'colar plano traz tarefas e anotações');
  confere(await p.evaluate(() => db.agendados.some(a => a.desc === 'Sinal do hotel' && a.valor === 250)),
    'colar plano cria o lançamento futuro');

  confere(await p.evaluate(() => !(window.__csp || []).length), 'o app inteiro roda com a política de segurança (CSP) do site: ' + await p.evaluate(() => (window.__csp || []).join(', ') || 'sem bloqueios'));
  await ctx.close();
}

// Extratos de mentira, só para o teste (mesmo formato dos bancos: OFX e CSV com Crédito/Débito).
const OFX_TESTE = `OFXHEADER:100
<OFX><BANKTRANLIST>
<STMTTRN><TRNTYPE>PAYMENT</TRNTYPE><DTPOSTED>20260310</DTPOSTED><TRNAMT>-120.50</TRNAMT><FITID>A1</FITID>
<MEMO>Pagamento de Titulo: "CONDOMINIO EDIFICIO TESTE"</MEMO><NAME>CONDOMINIO EDIFICIO TESTE</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20260305</DTPOSTED><TRNAMT>900.00</TRNAMT><FITID>A2</FITID>
<MEMO>Pix recebido: "Cp :123-FULANA DE TAL"</MEMO><NAME>Fulana de Tal</NAME></STMTTRN>
<STMTTRN><TRNTYPE>PAYMENT</TRNTYPE><DTPOSTED>20260304</DTPOSTED><TRNAMT>-30.00</TRNAMT><FITID>A3</FITID>
<MEMO>Compra no debito: "No estabelecimento LANCHONETE TESTE"</MEMO><NAME>Lanchonete Teste</NAME></STMTTRN>
</BANKTRANLIST></OFX>`;
const CSV_TESTE = `Extrato de: Ag: 1 | Conta: 2;;;;;
Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
05/03/2026;TRANSF SALDO C/SAL P/CC;111;2.500,00; ;2.500,00
06/03/2026;PACOTE DE SERVICOS;222; ;16,65;2.483,35
;;;;;
Os dados acima tem como base 10/03/2026;;;;;`;

async function importacaoExtrato(navegador, url, erros) {
  console.log('Importação de extrato com triagem');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('extrato: ' + e.message));
  const avisos = [];
  p.on('dialog', d => { avisos.push(d.message()); d.accept(); });
  await p.goto(url);
  const salvos = () => p.evaluate(() => (JSON.parse(localStorage.getItem('apg-dados-v1')) || { lancamentos: [] }).lancamentos);
  // Escolhe o arquivo e responde "de onde é este extrato" (banco + conta/cartão).
  const importar = async (nome, conteudo, banco, meio = 'debito', titular = 'Gustavo') => {
    await abrirMais(p, 'extratos');
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-a=importarExtrato]')]);
    await fc.setFiles({ name: nome, mimeType: 'text/plain', buffer: Buffer.from(conteudo, 'latin1') });
    await p.waitForSelector('dialog [name=banco]');
    if (banco) await p.fill('dialog [name=banco]', banco);
    if (titular) await p.fill('dialog [name=titular]', titular);
    await p.check(`dialog [name=meio][value=${meio}]`, { force: true });
    await p.click('dialog >> text=Continuar');
    await p.waitForSelector('.tri-progresso');
  };
  const cartao = texto => p.locator('.tri', { hasText: texto });

  await importar('extrato.ofx', OFX_TESTE, 'Inter');
  confere(await p.locator('.tri').count() === 3, 'OFX: encontra os 3 movimentos');
  confere((await p.textContent('.selo')).includes('Inter') && (await p.textContent('.selo')).includes('débito'), 'triagem mostra o banco e o tipo escolhidos');
  confere((await salvos()).length === 0, 'nada entra nas finanças antes de confirmar');
  confere(await cartao('CONDOMINIO').locator('[data-f=desc]').inputValue() === 'Condomínio Edificio Teste', 'pré-preenche a descrição');
  confere(await cartao('CONDOMINIO').locator('[data-f=categoria]').inputValue() === 'Moradia', 'sugere a categoria');

  await cartao('LANCHONETE').locator('[data-f=desc]').fill('Lanche da tarde');
  await cartao('LANCHONETE').locator('[data-a=triConfirmar]').click();
  let l = await salvos();
  confere(l.length === 1 && l[0].desc === 'Lanche da tarde' && l[0].valor === 30 && l[0].tipo === 'despesa' && l[0].data === '2026-03-04', 'confirmar grava só aquele lançamento, com a edição feita');
  confere(l[0].banco === 'Inter' && l[0].meio === 'debito' && l[0].titular === 'Gustavo', 'lançamento guarda o banco, se é débito ou crédito e de quem é a conta');
  await cartao('FULANA').locator('[data-a=triIgnorar]').click();
  confere((await salvos()).length === 1 && await p.locator('.tri').count() === 1, 'ignorar descarta sem gravar');
  await p.click('.tri-revisados summary');
  await p.locator('.tri-feito', { hasText: 'Lanche da tarde' }).locator('[data-a=triDesfazer]').click();
  confere((await salvos()).length === 0 && await p.locator('.tri').count() === 2, 'desfazer tira o lançamento e devolve para a triagem');
  await cartao('LANCHONETE').locator('[data-a=triConfirmar]').click();
  await p.click('[data-a=sairTriagem]');   // sai com pendentes: a triagem fica pausada
  confere((await salvos()).length === 1 && await p.isVisible('text=Extrato'), 'sair da triagem mantém só o que foi confirmado');
  confere(await p.isVisible('text=Triagem em andamento'), 'sair com pendentes deixa a triagem pausada');
  await p.reload();
  confere(await p.isVisible('.comp >> text=Triagem:'), 'triagem pausada continua lá depois de fechar e abrir o app (nos compromissos do Início)');
  await p.click('[data-a=retomarTriagem]');
  confere(await p.locator('.tri').count() === 1 && await cartao('CONDOMINIO').count() === 1, 'continuar triagem volta com os pendentes');
  await p.click('[data-a=sairTriagem]');

  await importar('extrato.ofx', OFX_TESTE, 'Inter');
  confere(await p.locator('.tri').count() === 2 && await p.locator('.tri-dups .tri-feito', { hasText: 'Lanche da tarde' }).count() === 1,
    'reimportar: o que já foi importado fica de fora da triagem');
  confere((await salvos()).length === 1, 'reimportar não duplica nada sozinho');
  await p.click('[data-a=sairTriagem]');

  // Mesmo valor, mesma data, vindo de outro arquivo: precisa avisar e pedir confirmação.
  await importar('outro.csv', 'Data;Histórico;Valor\n04/03/2026;LANCHE REPETIDO;-30,00', 'Bradesco');
  confere(await cartao('LANCHE REPETIDO').locator('.tri-aviso.forte').count() === 1, 'valor já lançado aparece com aviso na triagem');
  avisos.length = 0;
  await cartao('LANCHE REPETIDO').locator('[data-a=triConfirmar]').click();
  confere(avisos.some(a => a.includes('já estar lançado')), 'confirmar um valor repetido pede confirmação extra');
  await p.locator('.tri-revisados .tri-feito', { hasText: 'Lanche repetido' }).locator('[data-a=triDesfazer]').click();
  await cartao('LANCHE REPETIDO').locator('[data-a=triIgnorar]').click();
  await p.click('[data-a=sairTriagem]');

  // Fatura do cartão: compra vem com valor positivo e deve virar despesa no crédito.
  await importar('fatura.csv', 'Data,Lançamento,Categoria,Tipo,Valor\n02/03/2026,FARMACIA TESTE,SAUDE,Compra à vista,"R$ 45,90"', 'Inter', 'credito', 'Conjunta');
  confere(await cartao('FARMACIA').locator('[data-f=tipo]').inputValue() === 'despesa' && await cartao('FARMACIA').locator('[data-f=categoria]').inputValue() === 'Saúde', 'fatura do cartão: compra vira despesa');
  await cartao('FARMACIA').locator('[data-a=triConfirmar]').click();
  await p.click('[data-a=sairTriagem]');
  l = await salvos();
  confere(l.length === 2 && l.some(x => x.valor === 45.9 && x.meio === 'credito' && x.banco === 'Inter' && x.titular === 'Conjunta'), 'compra do cartão fica marcada como crédito, com o titular escolhido');

  // Cancelar a importação inteira, no meio da triagem, apaga até o que já foi confirmado.
  const antes = (await salvos()).length;
  await importar('cancelar.csv', 'Data;Histórico;Valor\n07/03/2026;COMPRA A;-11,00\n08/03/2026;COMPRA B;-22,00\n09/03/2026;COMPRA C;-33,00', 'Nubank');
  await cartao('COMPRA A').locator('[data-a=triConfirmar]').click();
  await cartao('COMPRA B').locator('[data-a=triConfirmar]').click();
  confere((await salvos()).length === antes + 2, 'antes de cancelar: 2 confirmados gravados');
  await p.click('[data-a=cancelarImportacao]');
  confere((await salvos()).length === antes && !(await p.isVisible('.tri-progresso')), 'cancelar importação apaga os já confirmados e sai da triagem');

  // Cancelar depois, pela aba Dados.
  await importar('depois.csv', 'Data;Histórico;Valor\n07/03/2026;COMPRA D;-44,00\n08/03/2026;COMPRA E;-55,00', 'Nubank');
  await cartao('COMPRA D').locator('[data-a=triConfirmar]').click();
  await cartao('COMPRA E').locator('[data-a=triConfirmar]').click();
  await p.click('text=Concluir');
  await abrirMais(p, 'extratos');
  confere(await p.isVisible('text=depois.csv') && await p.isVisible('text=Histórico de extratos'), 'aba Extratos mostra o histórico');
  await p.locator('.lote', { hasText: 'depois.csv' }).locator('.lote-cab').click();
  confere(await p.locator('.lote.aberto .mov', { hasText: 'Compra d' }).count() === 1, 'abrir um extrato do histórico mostra os lançamentos dele');
  await p.locator('.lote', { hasText: 'depois.csv' }).locator('[data-a=desfazerLote]').click();
  confere((await salvos()).length === antes && !(await p.isVisible('text=depois.csv')), 'cancelar importação pelo histórico apaga todos os lançamentos dela');
  await p.click('.nav >> text=Finanças');

  await importar('extrato.csv', CSV_TESTE, 'Bradesco');
  confere(await p.locator('.tri').count() === 2, 'CSV do banco: lê crédito e débito e ignora o resto');
  confere(await cartao('C/SAL').locator('[data-f=categoria]').inputValue() === 'Salário' && await cartao('C/SAL').locator('[data-f=tipo]').inputValue() === 'receita', 'CSV: crédito vira receita (salário)');
  confere(await cartao('PACOTE').locator('[data-f=desc]').inputValue() === 'Pacote de serviços', 'CSV: acerta acentos (arquivo em Latin-1)');
  await cartao('C/SAL').locator('[data-a=triConfirmar]').click();
  await cartao('PACOTE').locator('[data-a=triConfirmar]').click();
  await p.waitForSelector('text=Tudo revisado!');
  l = await salvos();
  confere(l.length === 4 && l.some(x => x.valor === 2500 && x.tipo === 'receita') && l.some(x => x.valor === 16.65 && x.tipo === 'despesa'), 'tudo revisado: lançamentos gravados com os valores certos');
  await p.click('text=Concluir');

  // Triagem automática: usa o histórico ("Pix: Armazem do ze" já era Mercado), ignora estorno e deixa repetido para revisar.
  await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('apg-dados-v1'));
    d.lancamentos.push({ id: 'hist1', tipo: 'despesa', desc: 'Pix: Armazem do ze', categoria: 'Mercado', valor: 12, data: '2026-02-01' });
    d.lancamentos.push({ id: 'hist2', tipo: 'despesa', desc: 'Academia', categoria: 'Saúde', valor: 99, data: '2026-04-10' });
    localStorage.setItem('apg-dados-v1', JSON.stringify(d));
  });
  await p.reload();
  await importar('auto.csv', 'Data;Histórico;Valor\n10/04/2026;ARMAZEM DO ZE;-50,00\n11/04/2026;PIX ENVIADO UBER;-20,00\n11/04/2026;PIX ENVIADO DEVOLVIDO UBER;20,00\n10/04/2026;ACADEMIA;-99,00\n12/04/2026;LOJA NOVA;-30,00', 'Inter');
  await p.click('[data-a=triAuto]');
  const resumo = await p.textContent('dialog .auto-resumo');
  confere(/2\s*lançamentos confirmados/.test(resumo) && /2\s*ignorados/.test(resumo) && /1\s*para você revisar/.test(resumo), 'triagem automática mostra o resumo antes de aplicar');
  await p.click('dialog >> text=Fazer triagem automática');
  l = await salvos();
  const armazem = l.find(x => x.valor === 50);
  confere(armazem && armazem.categoria === 'Mercado' && l.some(x => x.valor === 30 && x.categoria === 'Outros'), 'triagem automática redistribui a categoria pelo histórico e confirma');
  confere(!l.some(x => x.valor === 20) && await p.locator('.tri').count() === 1 && await p.isVisible('.tri:has-text("ACADEMIA")'), 'estorno é ignorado e o valor já lançado fica para revisar');

  // Dados gerais e detalhes: Bradesco (agência/conta, saldo por movimento, data do extrato) e Inter (cidade, saldo final).
  await p.click('[data-a=cancelarImportacao]');
  await importar('brad.csv', `Extrato de: Ag: 367 | Conta: 64163-4;;;;;
Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
05/05/2026;TRANSF SALDO C/SAL P/CC;500367;1.000,00; ;1.100,00
06/05/2026;PACOTE DE SERVICOS;11225; ;18,65;1.081,35
;;;;;
Os dados acima tem como base 10/05/2026 às 23:10 e estão sujeitos a alterações.;;;;;`, '', 'debito', 'Gustavo');
  confere((await p.textContent('.sub')).includes('Ag 367 · Conta 64163-4') && (await p.textContent('.sub')).includes('às 23:10'), 'Bradesco: mostra agência, conta, saldo final e data/hora do extrato');
  confere((await p.textContent('.selo')).includes('Bradesco'), 'Bradesco é reconhecido pelo formato do arquivo');
  confere((await p.textContent('.tri:has-text("PACOTE")')).includes('Tarifa') && await cartao('PACOTE').locator('[data-f=categoria]').inputValue() === 'Tarifas bancárias', 'tipo de operação aparece e puxa a categoria');
  await p.click('[data-a=triAuto]'); await p.click('dialog >> text=Fazer triagem automática');
  await menuFin(p, 'contas');
  await p.click('.cc-contas >> text=Bradesco');
  await p.click('[data-a=contaTudo]');
  confere((await p.textContent('.hero .saldo-val')).replace(/\s/g, ' ').includes('1.081,35') && await p.isVisible('text=Conferido com o banco'), 'conta corrente segue o saldo informado pelo banco');
  confere(await p.locator('.cc-saldo:has-text("✓")').count() === 2, 'cada movimento mostra ✓ quando bate com o saldo do banco');
  await p.click('[data-a=contaTudo]');
  await abrirMais(p, 'extratos');
  await importar('inter.ofx', `<OFX><BANKACCTFROM><BANKID>077</BANKID><BRANCHID>0001-9</BRANCHID><ACCTID>999</ACCTID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>PAYMENT</TRNTYPE><DTPOSTED>20260509</DTPOSTED><TRNAMT>-18.00</TRNAMT><FITID>C1</FITID>
<MEMO>Compra no debito: "No estabelecimento Heitorcezar"</MEMO><NAME>Heitorcezar           Rio Do Sul   Bra</NAME></STMTTRN></BANKTRANLIST>
<LEDGERBAL><BALAMT>2.34</BALAMT><DTASOF>20260510</DTASOF></LEDGERBAL></OFX>`, 'Inter');
  confere((await p.textContent('.tri:has-text("Heitorcezar")')).includes('📍 Rio do Sul') && (await p.textContent('.sub')).includes('saldo final R$'), 'Inter: mostra a cidade da compra e o saldo final do extrato');
  confere(await cartao('Heitorcezar').locator('[data-f=desc]').inputValue() === 'Heitorcezar', 'descrição da compra fica só com o estabelecimento');
  await p.click('[data-a=cancelarImportacao]');

  // Sicredi (CSV, do mais novo para o mais antigo): banco, CPF/CNPJ, horário e banco de origem do Pix, data da compra no cartão.
  await importar('sicredi.csv', `Data;Descricao;CodTransacao;Identificador;Tipo;Valor;Saldo
06/05/2026;PAGAMENTO PIX - 12345678909 FULANO DE TAL;664;E8778153020260506111811abcdefghijk;DEBITO;- R$ 100,00;R$ 50,00
06/05/2026;PAGAMENTO BOLETO -  12345678000195 LOJA TESTE LTDA;128;OC-1;DEBITO;- R$ 50,00;R$ 150,00
05/05/2026;CARTAO DEBITO - PADARIA TESTE - BR;282;TRA-1-20260503-1;DEBITO;- R$ 10,00;R$ 200,00
04/05/2026;RECEBIMENTO PIX - 12345678909 FULANO DE TAL;668;E00416968202605041509abc-CREDIT;CREDITO;+ R$ 210,00;R$ 210,00`, '', 'debito', 'Gustavo');
  confere((await p.textContent('.selo')).includes('Sicredi') && (await p.textContent('.sub')).includes('saldo final R$') && (await p.textContent('.sub')).includes('50,00'), 'Sicredi: reconhece o banco e o saldo final é o do movimento mais novo');
  const pix = await p.textContent('.tri:has-text("PAGAMENTO PIX")');
  confere(pix.includes('08:18') && pix.includes('CPF 123.456.789-09') && await cartao('PAGAMENTO PIX').locator('[data-f=desc]').inputValue() === 'Pix: Fulano de Tal', 'Sicredi: Pix com horário, CPF e nome da pessoa');
  confere((await p.textContent('.tri:has-text("RECEBIMENTO PIX")')).includes('veio do Inter') && (await p.textContent('.tri:has-text("CARTAO DEBITO")')).includes('compra em 03/05/2026'), 'Sicredi: banco de origem do Pix recebido e dia da compra no cartão');
  confere((await p.textContent('.tri:has-text("BOLETO")')).includes('CNPJ 12.345.678/0001-95'), 'Sicredi: CNPJ do boleto');
  await p.click('[data-a=cancelarImportacao]');

  // Detalhes: horário (quando o banco manda) e CPF/CNPJ ou banco do Pix tirados do texto.
  await importar('hora.ofx', `<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>PAYMENT</TRNTYPE><DTPOSTED>20260415143200[-3:BRT]</DTPOSTED><TRNAMT>-13.98</TRNAMT><FITID>H1</FITID>
<MEMO>Compra no debito: "No estabelecimento 51245806Larissa BOMBINHAS BRA"</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>PAYMENT</TRNTYPE><DTPOSTED>20260415</DTPOSTED><TRNAMT>-5.00</TRNAMT><FITID>H2</FITID>
<MEMO>Pix enviado: "Cp :60701190-LANCHONETE TESTE"</MEMO></STMTTRN></BANKTRANLIST></OFX>`, 'Inter');
  const cartaoLarissa = await p.textContent('.tri:has-text("Larissa")');
  confere(cartaoLarissa.includes('14:32') && cartaoLarissa.includes('CNPJ 51.245.806'), 'mostra o horário e a raiz do CNPJ quando o extrato traz');
  confere((await p.textContent('.tri:has-text("LANCHONETE TESTE")')).includes('Itaú'), 'mostra o banco do outro lado do Pix');
  await p.click('[data-a=cancelarImportacao]');
  await ctx.close();
}

// Triagem na nuvem: começa num "aparelho" e continua em outro, de onde parou.
async function triagemEntreAparelhos(navegador, url, erros) {
  console.log('Triagem continua em outro aparelho (nuvem simulada)');
  const aparelho = async (init) => {
    const ctx = await navegador.newContext();
    await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
    await ctx.route('**/vendor/firebase/**', r => r.fulfill({
      contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
    const p = await ctx.newPage();
    p.on('pageerror', e => erros.push('aparelhos: ' + e.message));
    p.on('dialog', d => d.accept());
    await p.addInitScript(init);
    await p.goto(url);
    await p.click('text=Entrar com Google');
    await p.waitForSelector('text=Olá, Maria');
    return { ctx, p };
  };
  const cartao = (p, texto) => p.locator('.tri', { hasText: texto });

  // Aparelho 1 (ex.: computador): importa, edita e confirma 1, deixa o resto pendente.
  let { ctx, p } = await aparelho(() => { window.__email = 'ok@gmail.com'; });
  await abrirMais(p, 'extratos');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-a=importarExtrato]')]);
  await fc.setFiles({ name: 'extrato.ofx', mimeType: 'text/plain', buffer: Buffer.from(OFX_TESTE, 'latin1') });
  await p.fill('dialog [name=banco]', 'Inter');
  await p.click('dialog >> text=Continuar');
  await p.waitForSelector('.tri');
  await cartao(p, 'LANCHONETE').locator('[data-a=triConfirmar]').click();
  await cartao(p, 'CONDOMINIO').locator('[data-f=desc]').fill('Condomínio de março');
  await cartao(p, 'CONDOMINIO').locator('[data-f=desc]').blur();
  await p.waitForFunction(() => window.__store.triagens.has('atual') && JSON.stringify(window.__store.triagens.get('atual')).includes('Condomínio de março'));
  confere(true, 'triagem é salva na nuvem, com as edições');
  const nuvem = await p.evaluate(() => window.__exportar());
  confere(await p.evaluate(() => localStorage.getItem('apg-triagem')) === null, 'com login, a triagem não fica presa no aparelho');
  await ctx.close();

  // Aparelho 2 (ex.: celular): outro navegador, mesma conta.
  ({ ctx, p } = await aparelho(`window.__email = 'ok@gmail.com'; window.__seed = JSON.parse(${JSON.stringify(nuvem)});`));
  confere(await p.isVisible('.comp >> text=Triagem:'), 'outro aparelho mostra a triagem em andamento');
  await p.click('[data-a=retomarTriagem]');
  confere(await p.locator('.tri').count() === 2 && await cartao(p, 'CONDOMINIO').locator('[data-f=desc]').inputValue() === 'Condomínio de março',
    'outro aparelho continua de onde parou (pendentes e edições)');
  await cartao(p, 'CONDOMINIO').locator('[data-a=triConfirmar]').click();
  await cartao(p, 'FULANA').locator('[data-a=triIgnorar]').click();
  await p.waitForSelector('text=Tudo revisado!');
  await p.click('text=Concluir');
  await p.waitForFunction(() => !window.__store.triagens.has('atual'));
  confere(await p.evaluate(() => window.__store.lancamentos.size) === 2, 'concluir no outro aparelho grava tudo e encerra a triagem na nuvem');
  await ctx.close();

  // Regras do Firebase ainda sem a triagem: continua funcionando no aparelho e avisa.
  ({ ctx, p } = await aparelho(() => { window.__email = 'ok@gmail.com'; window.__semRegraTriagem = true; }));
  await abrirMais(p, 'extratos');
  confere(await p.isVisible('text=falta atualizar as regras do Firebase'), 'sem a regra nova, avisa que a triagem fica só no aparelho');
  await ctx.close();

  // Categoria criada antes da regra existir (ficou só no aparelho) sobe para a nuvem quando a regra chega.
  ({ ctx, p } = await aparelho(() => {
    window.__email = 'ok@gmail.com';
    localStorage.setItem('apg-categorias', JSON.stringify([{ id: 'cat-local', nome: 'Internet', tipo: 'despesa', emoji: '🌐', img: '' }]));
  }));
  await p.waitForFunction(() => window.__store.categorias.has('cat-local'));
  confere(await p.evaluate(() => localStorage.getItem('apg-categorias')) === null, 'categorias que estavam só no aparelho vão para a nuvem');
  await ctx.close();
}

// Cidades: tela espelho da planilha, com a "ponte" (Apps Script) simulada.
async function cidadesPlanilha(navegador, url, erros) {
  console.log('Cidades sincronizadas com a planilha (ponte simulada)');
  const PONTE = 'https://script.google.com/macros/s/TESTE/exec';
  const planilha = [
    ['Blumenau', 'Blumenau (Médio Vale do Itajaí)', 'Vale do Itajaí', 'Sim', '', '', '-26,9155', '-49,0709'],
    ['Rio do Sul', 'Rio do Sul (Alto Vale do Itajaí)', 'Vale do Itajaí', 'Sim', '', 'minha cidade', '-27,2156', '-49,6430'],
    ['Lages', 'Campos de Lages (Serra Catarinense)', 'Serrana', 'Não', '', '', '-27,8150', '-50,3259'],
    ['Chapecó<img src=x onerror="window.__xss=1">', 'Chapecó (Oeste)', 'Oeste Catarinense', 'Não', '', '', '-27,1004', '-52,6152'],
  ];
  let fora = false, pedidos = [];
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/planilha-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PLANILHA_CIDADES = { url: '${PONTE}', id: 'abc' };` }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  await ctx.route(PONTE, r => {
    if (fora) return r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: 'erro' });
    const pedido = JSON.parse(r.request().postData()); pedidos.push(pedido);
    if (pedido.token !== 'token-teste') return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, erro: 'nao-autorizado' }) });
    (pedido.mudancas || []).forEach(m => { const l = planilha.find(x => x[0] === m.municipio); if (l) { l[3] = m.visitei ? 'Sim' : 'Não'; l[4] = m.data; l[5] = m.obs; } });
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, cidades: planilha }) });
  });
  // Mapa: o Leaflet vem de vendor/leaflet (mesmo endereço do app); nada mais de unpkg.
  await ctx.route(/unpkg\.com/, r => { erros.push('pediu o unpkg: ' + r.request().url()); r.abort(); });
  await ctx.route(/tile\.openstreetmap\.org/, r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('cidades: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => { window.__email = 'ok@gmail.com'; });
  await p.addInitScript(() => document.addEventListener('securitypolicyviolation', e => (window.__csp = window.__csp || []).push(e.violatedDirective + ' ' + e.blockedURI)));
  await p.goto(url);
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  await p.click('.nav >> text=Planos');
  await p.click('.cid-entrada');
  await p.waitForSelector('.cid-linha');
  confere(await p.locator('.cid-linha').count() === 4 && (await p.textContent('.hero .saldo-val')).includes('50'), 'lê as cidades da planilha e calcula o % visitado');
  confere(await p.isVisible('.cid-faixa.ok'), 'mostra que está sincronizado com a planilha');
  await p.waitForSelector('.cid-ponto, path.cid-pino');
  const mapaBase = await p.locator('path.cid-pino').count() > 0;
  confere(mapaBase, 'mapa estilo Maps carrega o Leaflet guardado dentro do app (vendor/leaflet)');
  confere(await p.locator('.cid-ponto, path.cid-pino').count() === 4 && await p.locator('.cid-ponto.on, path.cid-pino.on').count() === 2,
    `mapa mostra as cidades, com as visitadas em destaque (${mapaBase ? 'mapa estilo Maps' : 'mapa simples, sem Leaflet'})`);
  if (mapaBase) {
    await p.locator('path.cid-pino:not(.on)').first().click();
    await p.waitForSelector('.cid-pop');
    confere(await p.isVisible('.cid-pop >> text=Marcar como visitada'), 'tocar numa cidade do mapa abre o balão com o botão de marcar');
    await p.keyboard.press('Escape');
    for (const pino of await p.locator('path.cid-pino').all()) await pino.hover({ force: true });
    await p.waitForTimeout(200);
    confere(await p.evaluate(() => window.__xss === undefined) && (await p.locator('.leaflet-tooltip').allTextContents()).some(t => t.includes('<img')),
      'nome da cidade com código aparece como texto no balão do mapa (não roda)');
  }
  confere(await p.evaluate(() => !(window.__csp || []).length), 'login, Firebase e mapa funcionam com a política de segurança (CSP) do site: ' + await p.evaluate(() => (window.__csp || []).join(', ') || 'sem bloqueios'));

  await p.locator('.cid-linha', { hasText: 'Lages' }).locator('.cid-check').click();
  await p.waitForFunction(() => document.querySelector('.cid-faixa.ok') && !document.querySelector('.cid-linha small')?.textContent.includes('aguardando'));
  await p.waitForTimeout(300);
  confere(planilha[2][3] === 'Sim' && /\d{2}\/\d{2}\/\d{4}/.test(planilha[2][4]), 'marcar no app grava "Sim" e a data na planilha');

  // Editou na planilha (por fora): o app traz na próxima sincronização.
  planilha[3][3] = 'Sim'; planilha[3][5] = 'viagem de trabalho';
  await p.click('[data-a=cidSincronizar]');
  await p.waitForFunction(() => document.querySelectorAll('.cid-linha.on').length === 4);
  confere(await p.isVisible('text=viagem de trabalho'), 'mudança feita na planilha aparece no app');

  // Planilha fora do ar: guarda no aparelho e avisa.
  fora = true;
  await p.locator('.cid-linha', { hasText: 'Blumenau' }).locator('.cid-txt').click();
  await p.check('dialog [name=v][value=s]', { force: true });
  await p.fill('dialog [name=o]', 'Oktoberfest');
  await p.click('dialog >> text=Salvar');
  await p.waitForSelector('.cid-faixa.erro');
  confere((await p.textContent('.cid-faixa.erro')).includes('Não está sincronizando') && (await p.textContent('.cid-faixa.erro')).includes('1 alteração'), 'sem planilha: avisa que não está sincronizando e guarda a alteração');
  await p.click('.nav >> text=Início');
  confere(await p.isVisible('.comp >> text=Cidades não estão sincronizando'), 'o aviso aparece também na tela inicial');

  // Voltou: envia o que estava guardado.
  fora = false;
  await p.click('.nav >> text=Planos'); await p.click('.cid-entrada');
  await p.click('[data-a=cidSincronizar]');
  await p.waitForSelector('.cid-faixa.ok');
  confere(planilha[0][5] === 'Oktoberfest' && await p.evaluate(() => localStorage.getItem('apg-cidades-pend')) === null, 'quando a planilha volta, envia o que estava guardado');
  await ctx.close();
}

// Revisão por categoria e conta corrente (modo local, com lançamentos prontos).
async function revisaoEContas(navegador, url, erros) {
  console.log('Revisão por categoria e conta corrente');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const conta = { banco: 'Inter', meio: 'debito', titular: 'Gustavo' };
  await ctx.addInitScript(c => {
    if (localStorage.getItem('apg-dados-v1')) return;
    const L = (id, tipo, desc, categoria, valor, data, extra = c) => ({ id, tipo, desc, categoria, valor, data, ...extra });
    localStorage.setItem('apg-dados-v1', JSON.stringify({ versao: 1, planos: [], categorias: [], lancamentos: [
      L('h1', 'despesa', 'Pix: Uber do Brasil', 'Transporte', 25, '2026-01-05'),
      L('a', 'receita', 'Salário', 'Salário', 3000, '2026-03-05'),
      L('b', 'despesa', 'Pix: Uber do Brasil', 'Outros', 30, '2026-03-06'),
      L('c', 'despesa', 'Loja Qualquer', 'Outros', 100, '2026-03-07'),
      L('d', 'despesa', 'Uber do Brasil Tecnologia', 'Outros', 15, '2026-04-02'),
      L('e', 'despesa', 'Antigo', 'Outros', 5, '2025-01-01'),
    ] }));
  }, conta);
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('revisao: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  const salvos = () => p.evaluate(() => JSON.parse(localStorage.getItem('apg-dados-v1')).lancamentos);

  await p.click('.nav >> text=Finanças');
  await menuFin(p, 'revisao');
  await p.fill('form[data-f=revisaoInicio] [name=de]', '2026-01-01');
  await p.fill('form[data-f=revisaoInicio] [name=ate]', '2026-12-31');
  await p.locator('#rev-cat').locator('xpath=..').locator('.seletor-btn').click();
  confere((await p.textContent('.seletor-op[data-v="Outros"] .seletor-n')).trim() === '3' && await p.locator('.seletor-op.sem-mov[data-v="Moradia"]').count() === 1,
    'na revisão, a lista mostra quantos lançamentos cada categoria tem no período');
  await p.click('.seletor-painel .seletor-op[data-v="Outros"]');
  await p.click('text=Começar revisão');
  confere(await p.locator('.rev').count() === 3, 'revisão traz só a categoria e o período escolhidos');
  confere(await p.locator('.rev-sug').count() === 2, 'sugere pelo histórico (Uber → Transporte), sem sugerir a própria categoria');
  await p.click('[data-a=revAplicarSug]');
  let l = await salvos();
  confere(l.find(x => x.id === 'b').categoria === 'Transporte' && l.find(x => x.id === 'd').categoria === 'Transporte', 'aplicar sugestões muda as categorias de uma vez');
  await escolher(p, '.rev [data-f=categoria]', 'Compras');
  await p.click('.rev [data-a=revConfirmar]');
  l = await salvos();
  confere(l.find(x => x.id === 'c').categoria === 'Compras' && l.find(x => x.id === 'e').categoria === 'Outros', 'confirmar aplica a categoria escolhida e não mexe fora do período');
  confere(await p.isVisible('text=Revisão concluída!'), 'mostra quando a revisão termina');
  // Trocar filtro volta com o último período e categoria usados.
  await p.click('[data-a=revNova]');
  confere(await p.inputValue('form[data-f=revisaoInicio] [name=de]') === '2026-01-01' && await p.inputValue('#rev-cat') === 'Outros', 'trocar filtro traz a seleção anterior');
  // Pular todos e encerrar.
  await p.fill('form[data-f=revisaoInicio] [name=de]', '');
  await escolher(p, '#rev-cat', 'Transporte');
  await p.click('text=Começar revisão');
  const antesPular = JSON.stringify(await salvos());
  await p.click('[data-a=revPularTodos]');
  confere(await p.isVisible('text=Revisão concluída!') && JSON.stringify(await salvos()) === antesPular, 'pular todos termina a revisão sem mudar nada');
  await p.click('[data-a=revNova]');
  await p.fill('form[data-f=revisaoInicio] [name=de]', '');
  await escolher(p, '#rev-cat', 'Compras');
  await p.click('text=Começar revisão');
  await p.click('[data-a=revEncerrar]');
  confere(await p.isVisible('h1:has-text("Finanças")'), 'encerrar revisão volta para Finanças');

  // Conta corrente: saldo depois de cada movimento.
  await p.click('.nav >> text=Finanças');
  await menuFin(p, 'contas');
  await p.click('[data-a=contaTudo]');
  confere((await p.textContent('.hero .saldo-val')).replace(/\s/g, ' ').includes('2.825,00'), 'conta corrente: saldo atual = entradas − saídas da conta');
  confere(await p.locator('.cc-saldo').count() === 6, 'mostra cada movimentação com o saldo depois dela');
  await p.click('[data-a=contaTudo]');
  await p.evaluate(() => { ui.mes = '2026-03'; render(); });
  confere((await p.textContent('.hero .chips')).replace(/\s/g, ' ').includes('Saldo anterior R$ -30,00') || (await p.textContent('.hero .chips')).replace(/\s/g, ' ').includes('-R$ 30,00'), 'por mês: mostra o saldo anterior');

  // 💵 Dinheiro em casa: contar, saque (o lado do banco vira transferência), gasto em dinheiro e campo Conta.
  await p.evaluate(() => { ui.mes = mesAtual(); db.lancamentos.push({ id: 'sq1', tipo: 'despesa', desc: 'Saque', bruto: 'SAQUE BANCO 24 HORAS', categoria: 'Outros', valor: 200, data: hoje(), banco: 'Inter', meio: 'debito', titular: 'Ana' }); salvar(); render(); });
  const heroDin = async () => (await p.textContent('.hero .saldo-val')).replace(/\s/g, ' ');
  await p.click('[data-a=conta][data-v="Dinheiro|dinheiro|"]');
  await p.click('[data-a=dinContar]'); await p.fill('dialog [name=valor]', '500'); await p.click('dialog >> text=Salvar');
  confere((await heroDin()).includes('500,00') && await p.evaluate(() => db.lancamentos.some(l => l.meio === 'dinheiro' && l.categoria === TRANSF && l.valor === 500 && l.tipo === 'receita')),
    'dinheiro: contar cria um ajuste (transferência) e o saldo fica no valor contado');
  await p.click('[data-a=dinSaque][data-v=saque]'); await p.fill('dialog [name=valor]', '200');
  await p.selectOption('dialog [name=banco]', 'Inter|debito|Ana'); await p.click('dialog >> text=Salvar');
  await p.waitForTimeout(50);
  confere((await heroDin()).includes('700,00') && await p.evaluate(() => db.lancamentos.find(l => l.id === 'sq1').categoria === TRANSF),
    'dinheiro: saque entra no dinheiro e o saque do banco vira transferência (não conta duas vezes)');
  await p.click('[data-a=dinGasto]');
  confere(await p.inputValue('dialog [name=conta]') === 'Dinheiro|dinheiro|', 'gasto em dinheiro já vem com a conta Dinheiro escolhida');
  await p.fill('dialog [name=desc]', 'Feira'); await p.fill('dialog [name=valor]', '30'); await p.click('dialog >> text=Salvar');
  confere((await heroDin()).includes('670,00') && await p.evaluate(() => { const l = db.lancamentos.find(x => x.desc === 'Feira'); return l && l.meio === 'dinheiro' && l.banco === 'Dinheiro' && l.categoria !== TRANSF; }),
    'gasto em dinheiro sai do saldo do dinheiro e conta como despesa');
  // Campo Conta na janela: tirar a conta de um lançamento volta para "lançado à mão".
  await p.evaluate(() => modalLanc(db.lancamentos.find(x => x.desc === 'Feira')));
  await p.selectOption('dialog [name=conta]', ''); await p.click('dialog >> text=Salvar');
  confere(await p.evaluate(() => { const l = db.lancamentos.find(x => x.desc === 'Feira'); return !l.banco && !l.meio; }), 'trocar a conta para "sem conta" tira o banco do lançamento');
  // Importação: saque do banco que chega depois do saque anotado no Dinheiro já entra como transferência.
  await p.evaluate(() => { db.lancamentos.push({ id: 'dn2', tipo: 'receita', desc: 'Saque', categoria: TRANSF, valor: 80, data: hoje(), ...DINHEIRO });
    confirmarItem({ tipo: 'despesa', desc: 'Saque', bruto: 'SAQUE 24H', categoria: 'Outros', valor: 80, data: hoje(), origem: 'ofx:sq2' }, { banco: 'Inter', meio: 'debito', titular: 'Ana', lote: 'lt', arquivo: 'x', em: hoje() }); });
  confere(await p.evaluate(() => db.lancamentos.find(l => l.origem === 'ofx:sq2').categoria === TRANSF), 'saque importado depois vira transferência pelo par no Dinheiro');
  // 💳 Alelo: recarga e gastos ficam só no saldo do Alelo, fora dos totais do mês.
  const totais = () => p.evaluate(() => { const l = lancMes(mesAtual()).filter(contaNoSaldo); return [soma(l.filter(x => x.tipo === 'receita'), x => x.valor), soma(l.filter(x => x.tipo === 'despesa'), x => x.valor)].join('|'); });
  const antesAl = await totais();
  await p.evaluate(() => { ui.mes = mesAtual(); render(); });
  await p.click('[data-a=conta][data-v="Alelo|beneficio|"]');
  await p.click('[data-a=alRecarga]'); await p.fill('dialog [name=valor]', '600'); await p.fill('dialog [name=data]', await p.evaluate(() => hoje())); await p.click('dialog >> text=Salvar');
  await p.click('[data-a=alGasto]');
  confere(await p.inputValue('dialog [name=conta]') === 'Alelo|beneficio|', 'gasto no Alelo já vem com a conta Alelo');
  await escolher(p, 'dialog [name=categoria]', 'Alimentação');
  await p.fill('dialog [name=desc]', 'Almoço'); await p.fill('dialog [name=valor]', '40'); await p.click('dialog >> text=Salvar');
  confere((await heroDin()).includes('560,00') && await totais() === antesAl, 'Alelo: saldo próprio (recarga − gastos) e nada entra nos totais do mês');
  await p.click('[data-a=alRecarga]');
  confere(await p.inputValue('dialog [name=valor]') === '600', 'recarga seguinte já vem com o último valor (dá para trocar)');
  await p.click('dialog >> text=Cancelar');
  confere(await p.evaluate(() => !lembreteAlelo()), 'com a recarga do mês registrada, não lembra de novo');
  await p.evaluate(() => { ui.mes = mesDesloc(mesAtual(), 1); render(); });
  confere((await p.textContent('main')).includes('Recarga prevista') && (await heroDin()).includes('560,00'), 'mês seguinte mostra a recarga prevista (sem somar no saldo)');
  await p.evaluate(() => { ui.mes = mesAtual(); render(); });
  // Provisionada: a recarga dos meses que passaram do dia 15 é lançada sozinha (id fixo por mês: não duplica), marcada para conferir.
  const prov = await p.evaluate(() => {
    const r = recargasAlelo()[0], antes = r.data; r.data = mesDesloc(mesAtual(), -3) + '-15'; r.categoria = 'Salário'; r.subcategoria = 'Vale';
    aleloVisto = ''; provisionarAlelo(); aleloVisto = ''; provisionarAlelo();
    const autos = db.lancamentos.filter(l => l.auto && ehAlelo(l));
    const esperado = [-2, -1, 0].map(k => mesDesloc(mesAtual(), k)).filter(m => m + '-15' <= hoje());
    const ok = autos.length === esperado.length && autos.every(l => l.valor === 600 && l.id === 'alelo-rec-' + l.data.slice(0, 7) && !contaNoSaldo(l) && l.categoria === 'Salário' && l.subcategoria === 'Vale');
    const a = autos[0]; modalRecargaAlelo(a);
    return { ok, id: a.id, antes };
  });
  confere(prov.ok, 'recarga do Alelo provisionada sozinha todo dia 15 (com o último valor, sem duplicar)');
  confere(await p.inputValue('#rec-cat') === 'Salário', 'janela da recarga mostra a categoria (dá para trocar)');
  await p.fill('dialog [name=valor]', '650'); await p.click('dialog >> text=Salvar');
  confere(await p.evaluate(id => { const l = db.lancamentos.find(x => x.id === id); return l.valor === 650 && l.conferida; }, prov.id), 'conferir a recarga provisionada corrige o valor e tira o aviso');
  await p.evaluate(() => { db.lancamentos = db.lancamentos.filter(l => !l.auto); render(); });
  await p.click('[data-a=alLembrete]');
  confere(await p.isChecked('dialog [name=repete][value=mensal]') && (await p.inputValue('dialog [name=data]')).endsWith('-15'), 'lembrete do Alelo: tarefa todo mês no dia 15');
  await p.click('dialog >> text=Salvar');
  confere(await p.evaluate(() => db.tarefas.some(t => t.alelo && t.repete === 'mensal' && t.soLembrete)) && await p.locator('[data-a=alLembrete]').count() === 0, 'lembrete criado (o botão some)');
  await ctx.close();
}

// Lançamentos futuros: recorrente até uma data e data única; só entram no saldo ao confirmar.
async function lancamentosFuturos(navegador, url, erros) {
  console.log('Lançamentos futuros');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('agenda: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  const dados = () => p.evaluate(() => JSON.parse(localStorage.getItem('apg-dados-v1')));
  const datas = await p.evaluate(() => ({ hoje: hoje(), doisMesesAtras: somaDias(hoje(), -61), daqui10: somaDias(hoje(), 10), daqui4meses: somaDias(hoje(), 120) }));

  await p.click('.nav >> text=Finanças');
  await menuFin(p, 'agenda');
  // Recorrente: todo mês, começando há ~2 meses, até daqui a 4 meses.
  await p.click('[data-a=agNovo]');
  await p.fill('dialog [name=desc]', 'Aluguel');
  await p.fill('dialog [name=valor]', '1300');
  await escolher(p, 'dialog [name=categoria]', 'Moradia');
  await p.check('dialog [name=repete][value=mensal]', { force: true });
  await p.fill('dialog [name=inicio]', datas.doisMesesAtras);
  await p.fill('dialog [name=ate]', datas.daqui4meses);
  await p.click('dialog >> text=Salvar');
  // Data única no futuro.
  await p.click('[data-a=agNovo]');
  await p.fill('dialog [name=desc]', 'IPVA');
  await p.fill('dialog [name=valor]', '900');
  await p.check('dialog [name=repete][value=nao]', { force: true });
  await p.fill('dialog [name=inicio]', datas.daqui10);
  await p.click('dialog >> text=Salvar');

  let d = await dados();
  confere(d.agendados.length === 2 && d.lancamentos.length === 0, 'agendar não lança nada nas finanças');
  const vencidos = await p.locator('.ag-aviso [data-a=agConfirmar]').count();
  confere(vencidos >= 2 && vencidos <= 3, 'ocorrências que já venceram pedem confirmação');
  confere(await p.isVisible('text=IPVA') && await p.isVisible('text=Em 10 dias'), 'data futura aparece nos próximos, sem pedir confirmação');

  await p.locator('.ag-aviso [data-a=agConfirmar]').first().click();
  await p.fill('dialog [name=valor]', '1350');
  await p.click('dialog >> text=✓ Confirmar');
  d = await dados();
  confere(d.lancamentos.length === 1 && d.lancamentos[0].valor === 1350 && d.lancamentos[0].categoria === 'Moradia', 'confirmar cria o lançamento com o valor pago');
  await p.locator('.ag-aviso [data-a=agPular]').first().click();
  d = await dados();
  confere(d.lancamentos.length === 1 && Object.values(d.agendados.find(a => a.desc === 'Aluguel').feitos).some(f => f.estado === 'pulado'), 'pular marca a ocorrência sem lançar');

  // Já lançado pelo extrato: confirmar só marca como pago.
  const restante = await p.locator('.ag-aviso [data-a=agConfirmar]').count();
  if (restante) {
    await p.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('apg-dados-v1'));
      const o = vencidos()[0];
      d.lancamentos.push({ id: 'do-extrato', tipo: 'despesa', desc: 'Imobiliária', categoria: 'Moradia', valor: 1300, data: o.data, banco: 'Inter', meio: 'debito' });
      localStorage.setItem('apg-dados-v1', JSON.stringify(d));
    });
    await p.reload();
    await p.click('.nav >> text=Início');
    await p.locator('.comp[data-a=agConfirmar]').first().click();
    confere(await p.isVisible('dialog >> text=Já existe um lançamento parecido'), 'avisa quando o pagamento já veio pelo extrato');
    await p.click('dialog >> text=✓ Confirmar');
    d = await dados();
    confere(d.lancamentos.length === 2, 'marcar como pago não duplica o lançamento');
  }
  confere(await p.locator('.comp[data-a=agConfirmar]').count() === 0, 'sem nada vencido, o aviso some');
  await ctx.close();
}

async function modoNuvem(navegador, url, erros) {
  console.log('Modo nuvem (Firebase simulado)');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('nuvem: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => { window.__email = 'intruso@gmail.com'; });
  await p.goto(url);
  await p.waitForSelector('text=Entrar com Google');
  confere(!(await p.isVisible('.nav')), 'sem login só aparece a tela de entrada');

  await p.evaluate(() => { localStorage.setItem('apg-chat', '[{"de":"eu","txt":"segredo"}]'); localStorage.setItem('apg-panda', '{"x":1}'); });
  await Promise.all([p.waitForEvent('load'), p.click('text=Entrar com Google')]);   // recusado: limpa o aparelho e recarrega
  await p.waitForSelector('.aviso');
  confere((await p.textContent('.aviso')).includes('não está autorizado'), 'e-mail fora da lista é barrado');
  confere(await p.evaluate(() => !localStorage.getItem('apg-chat') && !!localStorage.getItem('apg-panda')),
    'login recusado apaga os dados guardados neste aparelho (menos o visual do panda)');

  await p.evaluate(() => { window.__email = 'ok@gmail.com'; });
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  confere(true, 'e-mail autorizado entra');

  await p.click('.ini-rapidas [data-v=despesa]');
  await p.fill('[name=valor]', '120'); await p.fill('[name=desc]', 'Mercado');
  await p.click('dialog >> text=Salvar');
  await p.waitForFunction(() => window.__store.lancamentos.size === 1);
  confere(true, 'lançamento é enviado para a nuvem');

  await p.click('.nav >> text=Finanças');
  await p.click('[data-a=apagarLanc]');
  await p.waitForFunction(() => window.__store.lancamentos.size === 0);
  confere(true, 'lançamento apagado some da nuvem');

  await abrirMais(p, 'dados');
  await p.evaluate(() => {
    localStorage.setItem('apg-chat', '[{"de":"eu","txt":"segredo"}]'); localStorage.setItem('apg-pluggy-cache', '{}');
    // Simula um pedido ao banco / ao chat que termina logo depois do "Sair": não pode gravar de novo.
    document.addEventListener('click', e => { if (e.target.closest('[data-a=sair]')) { gravarCacheBancos({ em: 1, contas: [] }); gravarChat(); gravarAuto({ dia: 'x' }); } });
  });
  await p.click('text=Sair');
  await p.waitForSelector('text=Entrar com Google');
  confere(true, 'sair volta para a tela de entrada');
  await p.waitForLoadState('load');   // "Sair" recarrega a página
  await p.waitForTimeout(500);         // dá tempo de um pedido ao banco que estava no meio terminar (não pode gravar nada)
  confere(await p.evaluate(() => !localStorage.getItem('apg-chat') && !localStorage.getItem('apg-pluggy-cache')),
    'sair apaga deste aparelho a conversa do chat e a cópia dos bancos');

  // Outra conta entrando num navegador onde a anterior deixou dados: apaga antes de mostrar qualquer coisa.
  await p.evaluate(() => { window.__email = 'ok@gmail.com'; localStorage.setItem('apg-verificado', 'outra@gmail.com'); localStorage.setItem('apg-chat', '[{"de":"eu","txt":"da outra"}]'); });
  await Promise.all([p.waitForEvent('load'), p.click('text=Entrar com Google')]);
  await p.waitForSelector('text=Entrar com Google');
  confere(await p.evaluate(() => !localStorage.getItem('apg-chat') && !localStorage.getItem('apg-verificado')),
    'outra conta entrando neste navegador: o que era da anterior é apagado antes');
  await p.evaluate(() => { window.__email = 'ok@gmail.com'; });
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  confere(await p.evaluate(() => localStorage.getItem('apg-verificado') === 'ok@gmail.com'), 'conta aceita pelo servidor fica marcada como dona do cache');
  // Login revogado (sem tocar em "Sair"): limpa igual.
  await p.evaluate(() => localStorage.setItem('apg-chat', '[{"de":"eu","txt":"segredo"}]'));
  // É o mesmo caminho de uma OUTRA ABA quando se toca em "Sair" nesta: respostas do chat/banco/cidades que chegam logo depois não gravam.
  await Promise.all([p.waitForEvent('load'), p.evaluate(() => { window.__revogar();
    gravarChat(); gravarCacheBancos({ em: 1, contas: [] }); gravarAuto({ dia: 'x' }); Cid.lista = [{ m: 'Cidade Teste' }]; guardarCidades(); })]);
  await p.waitForSelector('text=Entrar com Google');
  confere(await p.evaluate(() => !localStorage.getItem('apg-chat') && !localStorage.getItem('apg-verificado')),
    'login revogado pelo Firebase também apaga os dados deste aparelho');
  confere(await p.evaluate(() => ['apg-chat', 'apg-pluggy-cache', 'apg-pluggy-auto', 'apg-cidades'].every(k => localStorage.getItem(k) === null)),
    'saída vinda de outra aba: resposta atrasada do chat, do banco ou das cidades não grava nada de volta');
  await ctx.close();
}

// Calendário de tarefas: pessoas, tarefa nova, "Vi", concluir e envio para a ponte do Telegram (simulada).
async function calendarioTarefas(navegador, url, erros) {
  console.log('Calendário de tarefas (ponte do Telegram simulada)');
  const PONTE = 'https://script.google.com/macros/s/TESTE/exec';
  const pedidos = []; let ligados = [], grupo = false;
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/planilha-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PLANILHA_CIDADES = { url: '${PONTE}', id: 'abc' };` }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  await ctx.route(PONTE, r => {
    const pedido = JSON.parse(r.request().postData()); pedidos.push(pedido);
    const corpo = pedido.acao === 'teste' ? { ok: true, enviado: true } : pedido.acao === 'telegram' ? { ok: true, bot: 'MeuControleBot', ligados, grupo,
      codigos: Object.fromEntries((pedido.pessoas || []).concat('_grupo').map((id, i) => [id, String(i + 1).padStart(40, 'a')])) } : pedido.acao === 'tarefas' ? { ok: true, enviados: 1, falhas: [] } : { ok: true, cidades: [] };
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corpo) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('calendário: ' + e.message));
  const alertas = []; p.on('dialog', d => { alertas.push(d.message()); d.accept(); });
  await p.addInitScript(() => { window.__email = 'ok@gmail.com'; });
  await p.goto(url);
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  await p.click('.nav >> text=Agenda');
  confere(await p.isVisible('text=Primeiro passo'), 'calendário pede para cadastrar as pessoas');

  const novaPessoa = async (nome, email) => {
    await p.click('[data-a=calPessoa] >> nth=0');
    await p.fill('#modal [name=nome]', nome);
    if (email !== undefined) await p.fill('#modal [name=email]', email);
    await p.click('#modal button.pri');
  };
  await novaPessoa('Maria');
  await abrirMais(p, 'dados');
  confere(await p.isVisible('h1:has-text("Configurações")') && await p.isVisible('text=Pessoas e Telegram'), 'pessoas e Telegram ficam em Configurações');
  await novaPessoa('João', 'joao@teste.com');
  await p.waitForFunction(() => window.__store.pessoas.size === 2);
  const ids = await p.evaluate(() => Object.fromEntries([...window.__store.pessoas.values()].map(x => [x.nome, x.id])));
  confere(await p.evaluate(() => [...window.__store.pessoas.values()].find(x => x.nome === 'Maria').email === 'ok@gmail.com'),
    'pessoa guarda o e-mail do login');
  await p.waitForFunction(() => document.querySelectorAll('.cal-pessoa a[href*="t.me/MeuControleBot?start="]').length === 2).catch(() => {});
  confere(await p.locator('.cal-pessoa a[href*="t.me/MeuControleBot?start="]').count() === 2, 'cada pessoa tem o link para conectar o Telegram');
  const hrefs = await p.locator('.cal-pessoa a[href*="t.me/MeuControleBot?start="]').evaluateAll(as => as.map(a => a.getAttribute('href')));
  confere(hrefs.every(h => /start=[a-f0-9]{40}$/.test(h)) && !hrefs.some(h => Object.values(ids).some(id => h.includes(id))),
    'o link do Telegram leva um código de uso único da ponte, não o id da pessoa');
  confere(pedidos.some(x => x.acao === 'telegram' && (x.pessoas || []).length === 2), 'o app manda à ponte quem são as pessoas cadastradas');
  ligados = Object.values(ids);
  await p.click('[data-a=calTg]');
  await p.waitForSelector('.cal-pessoa >> text=Telegram conectado');
  confere(await p.locator('[data-a=calTeste]').count() === 2, 'depois de tocar em Iniciar no robô, aparece como conectado');
  confere(await p.locator('.cal-grupo a[href^="https://t.me/MeuControleBot?startgroup="]').count() === 1, 'oferece colocar o robô num grupo do casal');
  grupo = true;
  await p.click('[data-a=calTg]');
  await p.waitForSelector('.cal-grupo >> text=todos os avisos vão para o grupo');
  confere(await p.locator('.cal-grupo [data-a=calTeste][data-v=_grupo]').count() === 1, 'grupo conectado: avisos vão para o grupo, com teste próprio');
  confere(await p.isVisible('.cal-pessoa >> text=(você)'), 'o app reconhece quem está usando pelo e-mail');

  await p.click('.nav >> text=Agenda');
  await p.click('.topo [data-a=calNova]:not([data-v=rotina])');
  await p.fill('#modal [name=titulo]', 'Ligar para o fotógrafo');
  await p.fill('#modal [name=hora]', '19:30');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => window.__store.tarefas.size === 1);
  const t1 = await p.evaluate(() => [...window.__store.tarefas.values()][0]);
  confere(t1.para.length === 2 && Object.keys(t1.vistos).length === 1 && t1.vistos[t1.criadoPor], 'tarefa nova vai para os dois; quem criou já conta como visto');
  for (let i = 0; i < 40 && !pedidos.some(x => x.acao === 'tarefas' && x.tarefas.length === 1); i++) await p.waitForTimeout(100);
  const env = pedidos.filter(x => x.acao === 'tarefas').pop();
  confere(env && env.token === 'token-teste' && env.tarefas[0].vistos.length === 1 && env.pessoas.length === 2,
    'tarefa vai para a ponte (que avisa no Telegram quem ainda não viu)');
  confere(await p.isVisible('.cal-dia.sel i'), 'o dia da tarefa ganha a marquinha no calendário');

  // Tarefa criada pelo João para a Maria: aparece "para você ver" até ela tocar em "Vi".
  await p.evaluate(m => { db.tarefas.push({ id: 'tf-joao', titulo: 'Provar o terno', data: hoje(), hora: '', para: [m], vistos: {}, feito: false, criadoPor: 'x' }); salvar(); render(); }, ids['Maria']);
  await p.click('.nav >> text=Início');
  confere(await p.isVisible('.comp >> text=Provar o terno'), 'tarefa não vista aparece nos compromissos do Início');
  await p.click('.comp:has-text("Provar o terno")');
  await p.click('.cal-aviso [data-a=calVi]');
  await p.waitForFunction(m => Object.keys(window.__store.tarefas.get('tf-joao').vistos).includes(m), ids['Maria']);
  for (let i = 0; i < 40 && !pedidos.some(x => x.acao === 'tarefas' && x.tarefas.some(t => t.id === 'tf-joao' && t.vistos.length)); i++) await p.waitForTimeout(100);
  confere(pedidos.some(x => x.acao === 'tarefas' && x.tarefas.some(t => t.id === 'tf-joao' && t.vistos.length)), '"Vi" marca como vista e avisa a ponte para parar de insistir');

  await p.click('.nav >> text=Agenda');
  await p.locator('.cal-tarefa:has-text("Provar o terno") input[type=checkbox]').first().check();
  await p.waitForFunction(() => window.__store.tarefas.get('tf-joao').feito === true);
  for (let i = 0; i < 40 && !(pedidos.filter(x => x.acao === 'tarefas').pop().tarefas.every(t => t.id !== 'tf-joao')); i++) await p.waitForTimeout(100);
  confere(pedidos.filter(x => x.acao === 'tarefas').pop().tarefas.every(t => t.id !== 'tf-joao'), 'tarefa concluída sai da lista de avisos');

  // Rotinas: exemplo do remédio (todo dia 10:30 por 10 anos) e do trabalho (seg a sex, dois horários, só lembrete).
  await p.click('.topo [data-a=calNova][data-v=rotina]');
  await p.click('#modal [data-ex=remedio]');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => [...window.__store.tarefas.values()].some(t => t.repete === 'diaria'));
  const rem = await p.evaluate(() => [...window.__store.tarefas.values()].find(t => t.repete === 'diaria'));
  confere(rem.hora === '10:30' && rem.ate.slice(0, 4) === String(+rem.data.slice(0, 4) + 10) && rem.para.length === 1, 'exemplo do remédio: todo dia às 10:30 por 10 anos');
  confere(await p.evaluate(id => { const t = tarefa(id); return ocorreEm(t, somaDias(hoje(), 1)) && ocorreEm(t, somaDias(hoje(), 3000)) && !ocorreEm(t, somaDias(hoje(), 4000)); }, rem.id), 'rotina acontece todo dia até a data final');
  await p.evaluate(() => { ui.calDia = hoje(); render(); });
  await p.locator(`.cal-tarefa:has-text("Tomar o remédio") input[data-d="${rem.data}"]`).first().check();
  await p.waitForFunction(id => Object.keys(window.__store.tarefas.get(id).feitos || {}).length === 1, rem.id);
  confere(await p.evaluate(id => feitoNo(tarefa(id), hoje()) && !feitoNo(tarefa(id), somaDias(hoje(), 1)), rem.id), 'marcar a rotina vale só para aquele dia');
  await p.click('.topo [data-a=calNova][data-v=rotina]');
  await p.click('#modal [data-ex=trabalho]');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => [...window.__store.tarefas.values()].some(t => t.soLembrete));
  const trab = await p.evaluate(() => [...window.__store.tarefas.values()].find(t => t.soLembrete));
  confere(trab.dias.join() === '1,2,3,4,5' && trab.hora === '08:00' && trab.horaFim === '12:00' && trab.mais[0].hora === '13:30' && trab.mais[0].horaFim === '18:00',
    'horário semanal: seg a sex, 08:00–12:00 e 13:30–18:00');
  confere(await p.isVisible('text=Trabalho 💼') && (await p.textContent('.cal-pessoa:has-text("Trabalho")')).includes('08:00–12:00 e 13:30–18:00'), 'a rotina mostra os dois períodos');
  for (let i = 0; i < 40 && !pedidos.filter(x => x.acao === 'tarefas').pop().tarefas.some(t => t.soLembrete && t.mais.length); i++) await p.waitForTimeout(100);
  confere(pedidos.filter(x => x.acao === 'tarefas').pop().tarefas.some(t => t.repete === 'diaria' && t.feitos.length === 1), 'rotinas vão para a ponte com a repetição e o que já foi feito');

  await abrirMais(p, 'dados');
  await p.locator('[data-a=calTeste]').first().click();
  for (let i = 0; i < 30 && !alertas.some(a => a.includes('teste enviada')); i++) await p.waitForTimeout(100);
  confere(pedidos.some(x => x.acao === 'teste') && alertas.some(a => a.includes('teste enviada')), 'botão "Enviar teste" chama a ponte');
  await ctx.close();
}

// 🧠 Modelos de categoria: avaliação (validação cruzada) e sugestão na triagem para estabelecimento novo.
async function modelosCategoria(navegador, url, erros) {
  console.log('Modelos de categoria (aprendizado de máquina)');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('modelos: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  // Histórico de mentira: cada categoria tem uma palavra típica e nomes de lugares sempre diferentes.
  await p.evaluate(() => {
    const nomes = ['sol', 'lua', 'mar', 'rio', 'flor', 'pedra', 'vale', 'serra', 'praia', 'campo', 'bosque', 'monte', 'lago', 'ponte', 'vila', 'porto', 'ilha', 'norte', 'leste', 'oeste'];
    const grupos = [['Alimentação', ['restaurante', 'lanchonete', 'padaria']], ['Transporte', ['posto', 'combustivel', 'estacionamento']],
      ['Mercado', ['supermercado', 'atacadao', 'hortifruti']], ['Saúde', ['farmacia', 'drogaria', 'clinica']]];
    const d = { versao: 1, lancamentos: [], planos: [], categorias: [], agendados: [], tarefas: [], pessoas: [] };
    let n = 0;
    grupos.forEach(([cat, palavras], g) => nomes.forEach((nome, k) => {
      const palavra = palavras[k % palavras.length], outro = nomes[(k * 7 + g * 3) % nomes.length];
      const txt = `${palavra} ${nome} ${outro}`.toUpperCase();
      d.lancamentos.push({ id: 'h' + (n++), tipo: 'despesa', categoria: cat, valor: 10 + g * 40 + k, data: '2026-10-' + String(1 + (k % 28)).padStart(2, '0'),
        desc: txt.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()), bruto: 'Compra no debito: "' + txt + '"', banco: 'Inter', meio: 'debito' });
    }));
    localStorage.setItem('apg-dados-v1', JSON.stringify(d));
  });
  await p.reload();
  await abrirMais(p, 'dados');
  confere(await p.isVisible('text=Modelos de categoria') && await p.isVisible('text=80 lançamentos com categoria'), 'Configurações mostra o cartão de modelos');
  await p.click('[data-a=mlAvaliar]');
  await p.waitForSelector('.ml-tabela', { timeout: 60000 });
  const aval = await p.evaluate(() => ML.estado.aval);
  const linha = m => aval.tabela.find(t => t.modelo === m);
  confere(aval.tabela.length === 5 && aval.novos > 0, 'compara regra, logística e Random Forest em validação cruzada');
  confere(linha('regra').novos === 0 && Math.max(linha('log').novos, linha('rf').novos) >= 0.6, `o modelo acerta estabelecimentos novos (logística ${Math.round(linha('log').novos * 100)}%, RF ${Math.round(linha('rf').novos * 100)}%)`);
  confere(linha('regra+' + aval.escolhido).acerto >= linha('regra').acerto, 'regra + modelo acerta pelo menos tanto quanto só a regra');
  // Triagem: um restaurante que nunca apareceu.
  await p.evaluate(() => {
    ui.triagem = { arquivo: 'teste.ofx', banco: 'Inter', meio: 'debito', titular: '', lote: 'L1', em: hoje(), meta: {}, itens: [
      { id: 'n1', estado: 'pendente', tipo: 'despesa', bruto: 'Compra no debito: "RESTAURANTE ZEBRA AZUL"', desc: 'Restaurante Zebra Azul', categoria: 'Outros', valor: 18, data: '2026-11-10', avisos: [] }] };
    ui.naTriagem = true; ui.aba = 'extratos'; render();
  });
  await p.waitForSelector('.tri-ml', { timeout: 20000 });
  confere((await p.textContent('.tri-ml')).includes('Alimentação'), 'na triagem, o modelo sugere a categoria de um estabelecimento novo');
  await p.click('.tri-ml [data-a=triUsarModelo]');
  confere(await p.evaluate(() => ui.triagem.itens[0].categoria === 'Alimentação' && ui.triagem.itens[0].catManual), '"Usar" aplica a sugestão');
  await ctx.close();
}

// 🧮 Cotações: comparar fornecedores, menor total, fechar levando ao plano e colar uma cotação pronta.
async function cotacoesFornecedores(navegador, url, erros) {
  console.log('Cotações de fornecedores');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('cotações: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  await p.evaluate(() => { db.planos.push({ id: 'pc', tipo: 'casamento', nome: 'Nosso casamento', dataAlvo: '', meta: '', notas: '', aportes: [], tarefas: [],
    itens: [{ id: 'it-foto', desc: 'Fotografia e vídeo', previsto: 0, pago: 0 }] }); salvar(); render(); });
  await p.click('.nav >> text=Planos');
  await p.click('.cid-entrada[data-v=cotacoes]');
  await p.click('[data-a=cotNova]');
  await p.click('#cot-form label:has(input[name=modelo][value=foto])');
  confere((await p.inputValue('#cot-form [name=componentes]')).startsWith('Foto, Vídeo'), 'modelo "Foto e vídeo" preenche os componentes do preço');
  await p.fill('#cot-form [name=nome]', 'Foto e vídeo do casamento');
  await p.selectOption('#cot-plano', 'pc'); await p.selectOption('#cot-item', 'it-foto');
  await p.click('#modal button.pri');
  const forn = async (nome, foto, pre, contato) => {
    await p.click('.topo [data-a=cotNovoForn]');
    await p.fill('#forn-form [name=nome]', nome); await p.fill('#forn-form [name=contato]', contato);
    await p.click('#forn-form label:has(input[name=status][value=recebido])');
    await p.fill('#forn-form [name=v0]', String(foto)); if (pre) await p.fill('#forn-form [name=v2]', String(pre));
    await p.click('#modal button.pri');
  };
  await forn('Alexia Photo', 3390, 899, '(47) 9620-5673');
  await forn('Estúdio Caro', 5000, 0, '@estudiocaro');
  confere((await p.textContent('.grid .card:nth-child(1)')).replace(/\s/g, ' ').includes('4.289,00') && (await p.textContent('.grid .card:nth-child(1)')).includes('Alexia'), 'mostra o menor total (soma dos componentes)');
  confere(await p.locator('.cot-tabela tr.cot-menor').count() === 1 && (await p.textContent('.cot-tabela tbody tr:nth-child(2)')).replace(/\s/g, ' ').includes('+R$ 711,00'), 'comparativo destaca o menor e mostra quanto os outros custam a mais');
  confere(await p.locator('.cot-forn a[href^="https://wa.me/55479620"]').count() === 1 && await p.locator('.cot-forn a[href="https://instagram.com/estudiocaro"]').count() === 1, 'contato vira link de WhatsApp ou Instagram');
  await p.locator('.cot-forn:has-text("Alexia") select[data-c=cotStatus]').selectOption('fechado');
  await p.waitForFunction(() => plano('pc').itens[0].previsto === 4289);
  confere(true, 'fechar com um fornecedor leva o total para o previsto do item do plano');
  await p.click('.nav >> text=Planos'); await p.click('.plano:has-text("Nosso casamento")');
  confere(await p.isVisible('text=Cotações deste plano') && await p.isVisible('text=✅ Alexia Photo'), 'o plano mostra as cotações ligadas a ele');
  // Colar cotação pronta.
  await p.click('.nav >> text=Planos'); await p.click('.cid-entrada[data-v=cotacoes]');
  await p.click('[data-a=cotColar]');
  await p.fill('#modal textarea[name=texto]', JSON.stringify({ cotacao: { nome: 'Buffet', modelo: 'festa', componentes: ['Por pessoa × convidados', 'Bebidas'], campos: ['Cardápio'],
    fornecedores: [{ nome: 'Buffet A', status: 'Orçamento recebido', valores: { 'Por pessoa × convidados': '6.480,00', Bebidas: 2000 }, dados: { Cardápio: 'Churrasco' }, nota: 4 },
      { nome: 'Buffet B', status: 'A contatar', obs: 'Ligar segunda' }] } }));
  await p.click('#modal button.pri');
  await p.waitForSelector('h1:has-text("Buffet")');
  confere((await p.textContent('.grid .card:nth-child(1)')).replace(/\s/g, ' ').includes('8.480,00') && await p.locator('.cot-forn').count() === 2, 'colar cotação cria a comparação com os fornecedores');
  // Exportar: texto (WhatsApp/IA), .csv e .json (que volta pelo "Colar cotação").
  await p.click('.topo [data-a=cotExportar]');
  const txt = await p.textContent('.exp-previa');
  confere(txt.includes('# Buffet') && txt.includes('### Buffet A') && txt.includes('Cardápio: Churrasco') && txt.includes('Observações: Ligar segunda'), 'exportar gera o texto com todos os dados');
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('[data-exp=csv]')]);
  const conteudo = fs.readFileSync(await csv.path(), 'utf8');
  confere(conteudo.includes('Cotação;Fornecedor;Status;Total (R$)') && conteudo.includes('Buffet;Buffet A;Orçamento recebido;8480,00'), 'exporta planilha .csv (Excel)');
  const [js] = await Promise.all([p.waitForEvent('download'), p.click('[data-exp=json]')]);
  const json = fs.readFileSync(await js.path(), 'utf8');
  await p.click('#modal [data-a=fecharModal]');
  await p.click('.topo [data-a=cotVoltar]');
  await p.click('[data-a=cotColar]');
  await p.fill('#modal textarea[name=texto]', json.replace('"Buffet"', '"Buffet (cópia)"'));
  await p.click('#modal button.pri');
  await p.waitForFunction(() => db.cotacoes.some(c => c.nome === 'Buffet (cópia)' && c.fornecedores.length === 2 && totalForn(c, c.fornecedores.find(f => f.nome === 'Buffet A')) === 8480));
  confere(true, 'o .json exportado volta para o app pelo "Colar cotação"');
  await p.click('.nav >> text=Planos'); await p.click('.cid-entrada[data-v=cotacoes]');
  await p.click('[data-a=cotExportar][data-v=""]');
  confere((await p.textContent('.exp-previa')).includes('# Foto e vídeo do casamento') && (await p.textContent('.exp-previa')).includes('# Buffet (cópia)'), '"Exportar todas" junta todas as cotações');
  await ctx.close();
}

// ✨ Preencher com IA: a ponte (Gemini) é simulada; a IA só preenche as janelas, quem salva é o usuário.
async function preencherComIA(navegador, url, erros) {
  console.log('Preencher com IA (Gemini simulado)');
  const PONTE = 'https://script.google.com/macros/s/TESTE/exec';
  const pedidos = [];
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/planilha-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PLANILHA_CIDADES = { url: '${PONTE}', id: 'abc' };` }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  await ctx.route(PONTE, r => {
    const pedido = JSON.parse(r.request().postData()); pedidos.push(pedido);
    let corpo = { ok: true, cidades: [] };
    if (pedido.acao === 'tarefas') corpo = { ok: true, enviados: 0, falhas: [] };
    if (pedido.acao === 'backup') corpo = { ok: true, arquivo: 'backup-meu-controle-' + pedido.semana + '.json', pasta: 'https://drive.google.com/x', versaoPonte: 2 };
    if (pedido.acao === 'ia' && /Mensagem agora: falha uma vez/.test(pedido.texto) && !pedidos.some(x => x !== pedido && /falha uma vez/.test(x.texto || ''))) corpo = { ok: false, erro: 'Os servidores do Gemini estão sobrecarregados agora.' };
    else if (pedido.acao === 'ia') {
      let resp;
      if (/notas fiscais/.test(pedido.instrucao)) resp = { loja: 'Mercado Bom', data: '2026-11-29', total: 16.4,
        itens: [{ nome: 'Leite', descricao: 'LEITE INT 1L', qtd: 2, preco: 5.2, total: 10.4 }, { nome: 'banana', descricao: 'BANANA PRATA KG', qtd: 1, preco: 6, total: 6 }] };
      else if (/VOCÊ É O ASSISTENTE/.test(pedido.instrucao) && /Mensagem agora: extrato do vale/.test(pedido.texto)) resp = { resposta: 'Li o extrato:', tarefas: [], lancamentos: [
        { tipo: 'despesa', valor: 12.99, desc: 'Unibox Dinardelli', categoria: 'Alimentação', data: '2027-12-06', conta: 'alelo' },
        { tipo: 'despesa', valor: 95.76, desc: 'Unibox Dinardelli', categoria: 'Alimentação', data: '2026-11-25', conta: 'alelo' },
        { tipo: 'receita', valor: 530, desc: 'Seu Benefício Caiu', categoria: 'Salário', data: '2026-11-15', conta: 'alelo', recarga: true },
        { tipo: 'despesa', valor: 30, desc: 'Cinema', categoria: 'Lazer', data: '2026-11-29', conta: '' }] };
      else if (/VOCÊ É O ASSISTENTE/.test(pedido.instrucao) && /Mensagem agora: coloca/.test(pedido.texto)) resp = { resposta: 'Coloquei na lista:', lancamentos: [], tarefas: [], compras: ['2 leite', 'pão'] };
      else if (/VOCÊ É O ASSISTENTE/.test(pedido.instrucao)) resp = /Mensagem agora: quanto/.test(pedido.texto) ? { resposta: 'Você gastou R$ 15,00 em Transporte.', lancamentos: [], tarefas: [] }
        : { resposta: 'Anotei, confere:', lancamentos: [{ tipo: 'despesa', valor: 30, desc: 'Cinema', categoria: 'Lazer', data: '2026-11-29' }], tarefas: [] };
      else if (/sem chave/.test(pedido.texto)) corpo = { ok: false, erro: 'Falta colar a chave do Gemini em GEMINI_KEY no Apps Script.' };
      else if (/ORÇAMENTO DE FORNECEDOR/.test(pedido.instrucao)) resp = { fornecedor: { nome: 'Racun', contato: '@racun', valores: { video: 4900, 'Pré-wedding': null, Inventado: 99 }, dados: { 'serviço': 'Filme 5–8 min + íntegra' }, obs: 'Drone incluso' } };
      else if (/dentista/.test(pedido.texto)) resp = { tarefas: [{ titulo: 'Dentista', data: '2026-12-04', hora: '14:00', horaFim: '', repete: 'nao', para: ['João'], obs: '' }], lancamentos: [] };
      else resp = { lancamentos: [{ tipo: 'despesa', valor: 45.9, desc: 'Mercado Bom Preço', categoria: 'mercado', data: '2026-11-29' }, { tipo: 'despesa', valor: '20,00', desc: 'Uber', categoria: 'Categoria que não existe', data: 'ontem' }], tarefas: [] };
      if (resp) corpo = { ok: true, resposta: '```json\n' + JSON.stringify(resp) + '\n```' };
    }
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corpo) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('IA: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.addInitScript(() => { window.__email = 'ok@gmail.com'; });
  await p.goto(url);
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  await p.evaluate(() => { db.pessoas.push({ id: 'pe-maria', nome: 'Maria', email: 'ok@gmail.com' }, { id: 'pe-joao', nome: 'João', email: '' });
    db.lancamentos.push({ id: 'l-uber', tipo: 'despesa', desc: 'Uber', categoria: 'Transporte', valor: 15, data: '2026-10-01' }); salvar(); render(); });

  // Chat do Início: pergunta (com o resumo dos números) e registro com "Salvar".
  await p.fill('#chat-form input[name=texto]', 'quanto gastei este mês?');
  await p.click('.chat-enviar');
  await p.waitForSelector('.chat-msg.ia >> text=R$ 15,00');
  const pc = pedidos.filter(x => x.acao === 'ia').pop();
  confere(pc.instrucao.includes('DADOS DO APP') && pc.instrucao.includes('Uber') && pc.texto.includes('quanto gastei'), 'o chat responde com base num resumo dos números do app');
  await p.fill('#chat-form input[name=texto]', 'gastei 30 no cinema ontem');
  await p.click('.chat-enviar');
  await p.waitForSelector('.chat-prop >> text=Cinema');
  confere(pedidos.filter(x => x.acao === 'ia').pop().texto.includes('Conversa até agora'), 'o chat manda a conversa anterior como contexto');
  const antesChat = await p.evaluate(() => db.lancamentos.length);
  await p.click('.chat-prop [data-a=chatSalvar]');
  await p.waitForFunction(n => db.lancamentos.length === n + 1 && db.lancamentos.some(l => l.desc === 'Cinema' && l.valor === 30 && l.categoria === 'Lazer'), antesChat);
  await p.waitForSelector('.chat-prop >> text=Salvo');
  confere(true, '"Salvar" no chat cria o lançamento');
  await p.fill('#chat-form input[name=texto]', 'coloca leite e pão na lista');
  await p.click('.chat-enviar');
  await p.waitForSelector('.chat-prop >> text=Lista de compras');
  await p.click('.chat-prop:has-text("Lista de compras") [data-a=chatSalvar]');
  await p.waitForFunction(() => db.compras.some(x => x.nome === 'Leite' && x.naLista && x.qtd === '2') && db.compras.some(x => x.nome === 'Pão' && x.naLista));
  confere(true, 'pelo chat dá para pôr itens na lista de compras');
  // Celular: o Início vira só a conversa (panda + saudação + caixa embaixo) e os compromissos ficam em "Destaques".
  const msgsAntes = await p.evaluate(() => { const m = Chat.msgs; Chat.msgs = []; return m; });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => { ui.aba = 'inicio'; render(); });
  await p.waitForSelector('.tk .tk-ola');
  confere(await p.locator('.ini-hero').count() === 0 && await p.locator('.comp-card').count() === 0 && await p.isVisible('.tk-form input[name=texto]'), 'celular: o Início mostra só a conversa');
  if (process.env.FOTOS) await p.screenshot({ path: process.env.FOTOS + '/tk-1.png' });
  await p.click('.tk [data-a=novoGasto]');
  confere(await p.isVisible('#modal-body form'), 'celular: o ＋ do topo abre um lançamento novo direto');
  await p.click('#modal-body [data-a=fecharModal] >> nth=0');
  await p.click('[data-a=tkDestaques]');
  await p.waitForSelector('.tk-cartao');
  confere((await p.textContent('.tk-cartao')).includes('Saldo de'), 'Destaques: primeiro cartão é o saldo do mês, depois os compromissos');
  if (process.env.FOTOS) { await p.waitForTimeout(500); await p.screenshot({ path: process.env.FOTOS + '/tk-2.png' }); }
  await p.click('.tk-cartao [data-tk-sai]');
  await p.waitForSelector('h1:has-text("Finanças")');
  confere(await p.evaluate(() => !ui.tkDest), 'botão do cartão leva à tela e fecha os destaques');
  await p.evaluate(m => { Chat.msgs = m; ui.aba = 'inicio'; render(); }, msgsAntes);
  if (process.env.FOTOS) { await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(800); await p.screenshot({ path: process.env.FOTOS + '/tk-3.png' }); await p.emulateMedia({ colorScheme: 'light' }); }
  await p.setViewportSize({ width: 1280, height: 720 });
  await p.evaluate(() => render());
  confere(await p.locator('.ini-hero').count() === 1, 'computador continua com o Início completo');
  // Print de extrato: um lançamento por linha, conta Alelo, recarga e aviso do que já está no app; "Salvar todos".
  confere(pedidos.filter(x => x.acao === 'ia').pop().instrucao.includes('um item para CADA linha'), 'a IA é instruída a ler cada linha do extrato');
  await p.fill('#chat-form input[name=texto]', 'extrato do vale');
  await p.click('.chat-enviar');
  await p.waitForSelector('.chat-todos');
  confere((await p.textContent('.chat-msg:last-child')).includes('parece já lançado') && (await p.textContent('.chat-todos')).includes('(3)'), 'o que já está no app aparece marcado e fica fora do "Salvar todos"');
  const nAntes = await p.evaluate(() => db.lancamentos.length);
  await p.click('.chat-todos');
  const lidos = await p.evaluate(n => db.lancamentos.slice(n), nAntes);
  confere(lidos.length === 3 && lidos.every(l => l.meio === 'beneficio' && l.banco === 'Alelo') && lidos.some(l => l.data === '2026-12-06') &&
    lidos.some(l => l.recarga && l.tipo === 'receita' && l.valor === 530 && l.desc === 'Recarga Alelo'), 'salvar todos: 3 lançamentos na conta Alelo, recarga marcada e data sem ano corrigida');
  // Gemini fora do ar: "Tentar de novo" manda a mesma mensagem sem repetir a fala.
  await p.fill('#chat-form input[name=texto]', 'falha uma vez');
  await p.click('.chat-enviar');
  await p.waitForSelector('.chat-repetir');
  const nMsgs = await p.evaluate(() => Chat.msgs.length);
  await p.click('.chat-repetir');
  await p.waitForFunction(n => !Chat.pensando && Chat.msgs.length === n && !Chat.msgs[n - 1].erro, nMsgs);
  confere(pedidos.filter(x => /falha uma vez/.test(x.texto || '')).length === 2 && await p.locator('.chat-repetir').count() === 0, '"Tentar de novo" reenviou a mesma mensagem e a resposta substituiu o erro');
  // Backup semanal no Drive (pela ponte): só com a ponte nova; "Fazer backup agora" em Configurações.
  await p.evaluate(() => { registrarVersaoPonte({ versaoPonte: 1 }); ui.aba = 'dados'; render(); });
  confere(await p.isVisible('text=Precisa atualizar a ponte primeiro'), 'backup no Drive: avisa que a ponte precisa ser atualizada');
  await p.evaluate(() => { registrarVersaoPonte({ versaoPonte: 2 }); render(); });
  await p.click('[data-a=backupAgora]');
  await p.waitForFunction(() => (lerLS('apg-backup-drive', {}).semana || '') === semanaISO());
  const pb = pedidos.filter(x => x.acao === 'backup').pop();
  confere(pb && JSON.parse(pb.dados).lancamentos.length > 0 && /^\d{4}-S\d{2}$/.test(pb.semana), 'backup no Drive manda o mesmo .json do "Baixar backup", com a semana');
  await p.evaluate(() => render());
  confere(await p.isVisible('text=abrir a pasta'), 'Configurações mostra o último backup e o link da pasta');
  const nb = pedidos.filter(x => x.acao === 'backup').length;
  await p.evaluate(() => backupDrive(false)); await p.waitForTimeout(200);
  confere(pedidos.filter(x => x.acao === 'backup').length === nb, 'backup automático só 1 vez por semana');
  await p.evaluate(() => { ui.aba = 'inicio'; render(); });
  // Colar um print no chat (Ctrl+V): vira anexo com miniatura, dá para tirar e vai junto na mensagem.
  const colar = () => p.evaluate(async () => {
    const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([bin], 'image.png', { type: 'image/png' }));
    $('#chat-form input[name=texto]').focus();
    $('#chat-form input[name=texto]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await colar();
  await p.waitForSelector('#chat-anexo img');
  confere((await p.textContent('#chat-anexo')).includes('imagem colada'), 'colar uma imagem no chat mostra a miniatura do anexo');
  await p.click('[data-chat-tirar]');
  confere(await p.evaluate(() => !Chat.arquivo && $('#chat-anexo').hidden), 'o ✕ tira o anexo colado');
  await colar();
  await p.waitForSelector('#chat-anexo img');
  await p.fill('#chat-form input[name=texto]', 'quanto gastei com isso?');
  await p.click('.chat-enviar');
  await p.waitForFunction(() => !Chat.pensando);
  const pCol = pedidos.filter(x => x.acao === 'ia').pop();
  confere(pCol.arquivo?.tipo === 'image/jpeg' && pCol.arquivo.dados && await p.evaluate(() => $('#chat-anexo').hidden), 'a imagem colada vai junto para a IA e o anexo some depois do envio');
  // Botão Limpar: apaga a conversa (no computador e no celular).
  await p.click('.chat-topo [data-a=chatLimpar]');
  confere(await p.evaluate(() => Chat.msgs.length === 0) && await p.locator('.chat-topo [data-a=chatLimpar]:visible').count() === 0, '"🗑️ Limpar" apaga a conversa');
  await p.evaluate(() => { Chat.msgs = [{ de: 'eu', texto: 'oi' }]; gravarChat(); });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => render());
  await p.click('.tk-limpar');
  confere(await p.evaluate(() => Chat.msgs.length === 0), 'celular: "🗑️ Limpar" no topo apaga a conversa');
  await p.setViewportSize({ width: 1280, height: 720 });
  await p.evaluate(() => { Chat.msgs = []; gravarChat(); render(); });
  // Nota do mercado: registra a compra e o preço de cada produto (e mostra o que encareceu).
  await p.evaluate(() => { const l = db.compras.find(x => x.nome === 'Leite'); l.precos = [{ data: '2026-11-20', valor: 4.6, loja: 'Outro' }]; salvar(); });
  await p.click('.nav >> text=Agenda'); await p.click('.seg >> text=Compras');
  const [fcNota] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-a=compraNota]')]);
  await fcNota.setFiles({ name: 'nota.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await p.waitForSelector('#nota-form');
  confere(await p.inputValue('#nota-form [name=nome0]') === 'Leite' && await p.inputValue('#nota-form [name=nome1]') === 'Banana', 'a IA lê os itens da nota com nomes simples');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => { const l = db.compras.find(x => x.nome === 'Leite'); return l && !l.naLista && l.precos.length === 2 && l.precos[1].valor === 5.2 && l.compras.includes('2026-11-29'); });
  confere(await p.isVisible('.compra-precos >> text=+13%'), 'guarda o preço, tira da lista e mostra o que ficou mais caro');

  // Início: dois gastos numa frase → duas janelas para conferir.
  await p.evaluate(() => modalIA('auto'));
  await p.fill('#ia-form [name=texto]', 'gastei 45,90 no mercado ontem e 20 de uber');
  await p.click('#ia-form button.pri');
  await p.waitForSelector('#modal h2:has-text("1 de 2")');
  const ped = pedidos.find(x => x.acao === 'ia');
  confere(ped.token === 'token-teste' && ped.instrucao.includes('Categorias de despesa') && ped.instrucao.includes('Mercado') && ped.instrucao.includes('Quem está escrevendo é Maria'),
    'a IA recebe o login, as categorias e quem está escrevendo');
  confere(await p.inputValue('#modal [name=valor]') === '45.9' && await p.inputValue('#modal [name=desc]') === 'Mercado Bom Preço' &&
    await p.inputValue('#modal [name=categoria]') === 'Mercado' && await p.inputValue('#modal [name=data]') === '2026-11-29', 'janela do lançamento vem preenchida pela IA');
  const antes = await p.evaluate(() => db.lancamentos.length);
  await p.click('#modal button.pri');
  await p.waitForSelector('#modal h2:has-text("2 de 2")');
  confere(await p.inputValue('#modal [name=valor]') === '20' && await p.inputValue('#modal [name=categoria]') === 'Transporte',
    'categoria vem do histórico do app (Uber → Transporte) quando a da IA não existe; data inválida vira hoje');
  await p.click('#modal button.pri');
  await p.waitForFunction(n => db.lancamentos.length === n + 2, antes);
  confere(await p.evaluate(() => !db.lancamentos.some(l => '_ia' in l)), 'salvar cada janela cria o lançamento (sem guardar dados internos da IA)');

  // Erro da ponte aparece na janela, que continua aberta.
  await p.evaluate(() => modalIA('auto'));
  await p.fill('#ia-form [name=texto]', 'sem chave');
  await p.click('#ia-form button.pri');
  await p.waitForSelector('.ia-status.erro:has-text("GEMINI_KEY")');
  confere(await p.isVisible('#ia-form'), 'erro da IA aparece na janela sem perder o texto');
  await p.click('#modal [data-a=fecharModal]');

  // Agenda: tarefa para uma pessoa pelo nome.
  await p.click('.nav >> text=Agenda');
  await p.evaluate(() => modalIA('tarefa'));
  await p.fill('#ia-form [name=texto]', 'dentista sexta às 14h para o João');
  await p.click('#ia-form button.pri');
  await p.waitForSelector('#cal-form');
  confere(await p.inputValue('#cal-form [name=titulo]') === 'Dentista' && await p.inputValue('#cal-form [name=hora]') === '14:00' &&
    await p.isChecked('#cal-form input[name=para][value=pe-joao]') && !(await p.isChecked('#cal-form input[name=para][value=pe-maria]')), 'tarefa vem preenchida, para a pessoa citada');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => (db.tarefas || []).some(t => t.titulo === 'Dentista' && t.data === '2026-12-04' && t.para.join() === 'pe-joao'));
  confere(true, 'a tarefa da IA é salva depois de conferida');

  // Cotação: fornecedor a partir da mensagem/PDF.
  await p.evaluate(() => { db.cotacoes.push({ id: 'cv', nome: 'Vídeo', modelo: 'video', componentes: ['Vídeo', 'Pré-wedding', 'Deslocamento'], campos: ['Serviço'], fornecedores: [] });
    ui.aba = 'cotacoes'; ui.cotacao = 'cv'; salvar(); render(); });
  await p.click('[data-a=iaAbrir][data-v="fornecedor:cv"]');
  await p.fill('#ia-form [name=texto]', 'Olá! Pacote cinematográfico R$ 4.900 com drone');
  await p.click('#ia-form button.pri');
  await p.waitForSelector('#forn-form');
  confere(pedidos.filter(x => x.acao === 'ia').pop().instrucao.includes('"Pré-wedding":número ou null'), 'a IA recebe os componentes da cotação');
  confere(await p.inputValue('#forn-form [name=nome]') === 'Racun' && await p.inputValue('#forn-form [name=v0]') === '4900' && await p.inputValue('#forn-form [name=v1]') === '' &&
    await p.inputValue('#forn-form [name=c0]') === 'Filme 5–8 min + íntegra', 'fornecedor vem preenchido (chaves sem acento ou maiúscula também valem)');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => { const f = cotacao('cv').fornecedores[0]; return f && f.status === 'recebido' && JSON.stringify(f.valores) === '{"Vídeo":4900}' && f.obs === 'Drone incluso'; });
  confere(true, 'fornecedor da IA entra na cotação como "orçamento recebido"');
  await ctx.close();
}

// 🏦 Importação automática do banco (Pluggy simulada): 1x por dia, lança direto, sem duplicar.
async function buscarDoBanco(navegador, url, erros) {
  console.log('Importação automática do banco (Pluggy simulada)');
  const PONTE = 'https://script.google.com/macros/s/TESTE/exec';
  const pedidos = []; let extra = [], falharTx = false;
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/planilha-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PLANILHA_CIDADES = { url: '${PONTE}', id: 'abc' };` }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  await ctx.route(PONTE, r => {
    const pedido = JSON.parse(r.request().postData()); pedidos.push(pedido);
    let corpo = { ok: true, cidades: [] };
    if (pedido.acao === 'pluggy' && pedido.tipo === 'contas') corpo = { ok: true, investimentos: [], novas: {},
      itens: [{ id: 'it1', conector: 'MeuPluggy', status: 'UPDATED', atualizado: '2026-11-30T10:00:00Z', erro: '' }],
      contas: [{ id: 'acc1', itemId: 'it1', tipo: 'BANK', subtipo: 'CHECKING_ACCOUNT', nome: 'Conta Inter', apelido: '', numero: '123-4', saldo: 950, dono: 'MARIA TESTE', reservas: [] }] };
    if (pedido.acao === 'pluggy' && pedido.tipo === 'transacoes') corpo = { ok: true, transacoes: [
      { id: 'tx1', data: '2026-11-28T15:30:00.000Z', desc: 'PIX ENVIADO', raw: 'PIX ENVIADO', tipo: 'DEBIT', valor: -50, saldo: 950, status: 'POSTED', metodo: 'PIX', recebedor: 'JOAO DA SILVA', docRecebedor: '123.456.789-00' },
      { id: 'tx2', data: '2026-11-29T00:00:00.000Z', desc: 'SALARIO EMPRESA X', raw: '', tipo: 'CREDIT', valor: 3000, saldo: 1000, status: 'POSTED' },
      { id: 'tx3', data: '2026-11-30T00:00:00.000Z', desc: 'COMPRA PENDENTE', raw: '', tipo: 'DEBIT', valor: -10, status: 'PENDING' }, ...extra] };
    // A ponte devolve em 2 partes (cursor "depois"): o app tem de pedir o resto.
    if (corpo.transacoes) corpo = pedido.depois === 'c1' ? { ok: true, transacoes: corpo.transacoes.slice(1) } : { ok: true, transacoes: corpo.transacoes.slice(0, 1), depois: 'c1' };
    if (falharTx && pedido.tipo === 'transacoes') corpo = { ok: false, erro: 'pluggy-fora' };
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corpo) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('Pluggy: ' + e.message));
  const alertas = []; p.on('dialog', d => { alertas.push(d.message()); d.accept(); });
  await p.addInitScript(() => { window.__email = 'ok@gmail.com'; });
  await p.goto(url);
  await p.click('text=Entrar com Google');
  await p.waitForSelector('text=Olá, Maria');
  await p.waitForFunction(() => db.lancamentos.filter(l => (l.origem || '').startsWith('pluggy:')).length === 2);
  const ls = await p.evaluate(() => db.lancamentos.filter(l => (l.origem || '').startsWith('pluggy:')));
  const pix = ls.find(l => l.origem === 'pluggy:tx1'), sal = ls.find(l => l.origem === 'pluggy:tx2');
  confere(pedidos.some(x => x.acao === 'pluggy' && x.tipo === 'transacoes' && x.conta === 'acc1' && x.token === 'token-teste'), 'ao abrir o app, busca as transações das contas, com o login');
  confere(pix && pix.tipo === 'despesa' && pix.valor === 50 && pix.data === '2026-11-28' && pix.hora === '12:30' && /^Pix: Joao/i.test(pix.desc) && pix.saldoBanco === 950 &&
    pix.banco === 'Inter' && pix.titular === 'Maria' && pix.loteSaldo === 950 && /^Banco \(automático\)/.test(pix.loteArquivo),
    'lança direto, sem triagem: Pix vira "Pix: Fulano", com dia/hora de Brasília, banco, titular e saldo');
  confere(sal && sal.tipo === 'receita' && sal.data === '2026-11-29' && !ls.some(l => l.origem === 'pluggy:tx3'), 'entrada vira receita; pendentes ficam de fora');
  confere(!(await p.evaluate(() => ui.triagem)), 'não abre triagem');
  const nPedidos = pedidos.filter(x => x.tipo === 'transacoes').length;
  await p.click('.nav >> text=Finanças'); await p.click('.nav >> text=Início');
  await p.waitForTimeout(300);
  confere(pedidos.filter(x => x.tipo === 'transacoes').length === nPedidos, 'automático só 1 vez por dia (cuida dos limites grátis)');
  // Lançado à mão antes de chegar do banco: só ganha a origem, sem duplicar. Botão "Atualizar do banco" busca na hora.
  extra = [{ id: 'tx4', data: '2026-11-30T14:00:00.000Z', desc: 'PADARIA', raw: '', tipo: 'DEBIT', valor: -12.5, status: 'POSTED', loja: 'Padaria Pão Bom' }];
  await p.evaluate(() => { db.lancamentos.push({ id: 'mao', tipo: 'despesa', desc: 'Pão', categoria: 'Alimentação', valor: 12.5, data: '2026-11-30' }); salvar(); });
  await p.click('.nav >> text=Finanças');
  await p.click('.fin-acoes [data-a=pluggyImportar]');
  await p.waitForFunction(() => db.lancamentos.find(l => l.id === 'mao').origem === 'pluggy:tx4');
  const contagem = await p.evaluate(() => db.lancamentos.filter(l => l.valor === 12.5).length);
  confere(contagem === 1 && alertas.some(a => a.includes('ligados ao banco')), 'o que você já lançou à mão é ligado ao banco, sem duplicar');
  confere(alertas.some(a => a.includes('1 transação ainda pendente')), 'avisa quantas transações ainda estão pendentes no banco');
  await p.waitForSelector('.pl-pend');
  const pend = await p.evaluate(() => { const d = document.querySelector('.pl-pend'); d.open = true; return d.textContent; });
  confere(/Pendentes no banco/.test(pend) && pend.includes('COMPRA PENDENTE') && pend.includes('30/11') && pend.includes('Inter (conta, Maria)') && !(await p.evaluate(() => db.lancamentos.some(l => l.valor === 10 && l.data === '2026-11-30'))),
    'Bancos e cartões lista as transações pendentes para conferir (sem lançar)');
  confere((await p.evaluate(() => db.lancamentos.filter(l => l.origem === 'pluggy:tx1').length)) === 1, 'buscar de novo não duplica o que já veio do banco');
  // Configurações: banco/titular de cada conta e liga/desliga.
  await abrirMais(p, 'dados');
  await p.waitForSelector('text=Banco (Pluggy)');
  confere((await p.textContent('.pl-config')).length > 0 && (await p.textContent('main')).includes('banco atualizado pela Pluggy em'), 'mostra quando a Pluggy atualizou o banco');
  confere(await p.locator('a[href="https://meu.pluggy.ai/connections"]').count() === 1, 'atalho para atualizar a conexão no Meu Pluggy (a Pluggy não deixa pedir pela API)');
  await p.fill('[data-c=pluggyConta][data-f=titular]', 'Conjunta'); await p.press('[data-c=pluggyConta][data-f=titular]', 'Tab');
  await p.uncheck('[data-c=pluggyAuto]');
  const mem = await p.evaluate(() => ({ m: lerMemPluggy(), a: lerAuto() }));
  confere(mem.m.contas.acc1.titular === 'Conjunta' && mem.a.desligado === true, 'Configurações: escolher de quem é cada conta e desligar o automático');
  // Apagar e recomeçar pelo banco: baixa backup, apaga os do banco e reimporta reaproveitando descrição/categoria.
  await p.evaluate(() => { const l = db.lancamentos.find(x => x.origem === 'pluggy:tx1'); l.desc = 'Aluguel do João'; l.categoria = 'Moradia';
    db.lancamentos.push({ id: 'dinheiro', tipo: 'despesa', desc: 'Feira (dinheiro)', categoria: 'Mercado', valor: 40, data: '2026-11-27' },
      // Conta do mesmo banco, mas de outra pessoa e fora da Pluggy (veio por arquivo): não pode ser apagada.
      { id: 'outra-inter', tipo: 'despesa', desc: 'Farmácia da Bia', categoria: 'Saúde', valor: 50, data: '2026-11-28', banco: 'Inter', meio: 'debito', titular: 'Bia', origem: 'ofx:B1' }); salvar(); render(); });
  await p.click('[data-a=pluggyRecomecar]');
  await p.fill('#recomecar-form [name=de]', '2026-01-01');
  await p.check('#recomecar-form [name=certeza]');
  const [backup] = await Promise.all([p.waitForEvent('download'), p.click('#recomecar-form button.perigo')]);
  confere(backup.suggestedFilename().startsWith('backup-meu-controle-antes-do-recomeco'), 'antes de apagar, baixa um backup');
  await p.waitForFunction(() => { const l = db.lancamentos.find(x => x.origem === 'pluggy:tx1'); return l && l.desc === 'Aluguel do João' && l.loteArquivo.includes('recomeço'); });
  const depois = await p.evaluate(() => ({ pix: db.lancamentos.filter(x => x.origem === 'pluggy:tx1'), cat: db.lancamentos.find(x => x.origem === 'pluggy:tx1').categoria,
    dinheiro: db.lancamentos.some(x => x.id === 'dinheiro'), mao: db.lancamentos.some(x => x.id === 'mao') }));
  confere(depois.pix.length === 1 && depois.cat === 'Moradia', 'recomeço reimporta sem duplicar e o movimento volta com a descrição e a categoria que você tinha dado');
  confere(depois.dinheiro && !depois.mao, 'só apaga os dos bancos conectados; o lançado à mão sem banco continua');
  confere(await p.evaluate(() => { const o = db.lancamentos.filter(x => x.id === 'outra-inter'); const pix = db.lancamentos.find(x => x.origem === 'pluggy:tx1');
    return o.length === 1 && o[0].desc === 'Farmácia da Bia' && pix.desc !== 'Farmácia da Bia'; }),
    'recomeço só apaga as contas conectadas: a do mesmo banco de outra pessoa continua e a descrição dela não vai para outro movimento');
  confere(await p.evaluate(() => { const b = document.querySelector('[data-a=pluggyRecomecar]'); importando = true; render(); const d = document.querySelector('[data-a=pluggyRecomecar]').disabled; importando = false; render(); return d; }),
    'o botão "Apagar e recomeçar" fica desligado enquanto o app importa do banco');
  confere(pedidos.filter(x => x.tipo === 'transacoes').pop().de === '2026-01-01', 'busca no banco desde a data escolhida');
  // Recomeço com o banco falhando no meio: os lançamentos apagados voltam.
  falharTx = true;
  await p.click('[data-a=pluggyRecomecar]');
  await p.fill('#recomecar-form [name=de]', '2026-01-01');
  await p.check('#recomecar-form [name=certeza]');
  await Promise.all([p.waitForEvent('download'), p.click('#recomecar-form button.perigo')]);
  await p.waitForFunction(() => db.lancamentos.some(x => x.origem === 'pluggy:tx1' && x.desc === 'Aluguel do João'));
  confere(await p.evaluate(() => db.lancamentos.filter(x => x.origem === 'pluggy:tx1').length === 1), 'recomeço que falha no meio devolve os lançamentos apagados');
  await ctx.close();
}

// Bancos e cartões (Pluggy simulada): importação automática, retrato das contas, fatura, limite, parcelas,
// plano ligado a uma caixinha e contas que se repetem.
async function bancosECartoes(navegador, url, erros) {
  console.log('Bancos, cartões, parcelas e recorrentes (Pluggy simulada)');
  const PONTE = 'https://script.google.com/macros/s/TESTE/exec';
  const pedidos = [];
  const dia = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = { apiKey: "teste" };' }));
  await ctx.route('**/planilha-config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.PLANILHA_CIDADES = { url: '${PONTE}', id: 'abc' };` }));
  await ctx.route('**/vendor/firebase/**', r => r.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FIREBASE_FALSO[r.request().url().split('/').pop()] }));
  await ctx.route(PONTE, r => {
    const pedido = JSON.parse(r.request().postData()); pedidos.push(pedido);
    let corpo = { ok: true, cidades: [] };
    if (pedido.acao === 'tarefas') corpo = { ok: true, enviados: 0, falhas: [] };
    if (pedido.acao === 'pluggy' && pedido.tipo === 'contas') corpo = { ok: true,
      itens: [{ id: 'it1', conector: 'MeuPluggy', status: 'UPDATED', atualizado: new Date().toISOString(), erro: '' }],
      contas: [
        { id: 'acc1', itemId: 'it1', tipo: 'BANK', subtipo: 'CHECKING_ACCOUNT', nome: 'BANCO INTER', apelido: '', numero: '123-4', saldo: 904.53, dono: 'MARIA TESTE',
          investidoAuto: 904.53, reservas: [{ id: 'cx1', nome: 'Casamento', valor: 3100 }], credito: null },
        { id: 'acc2', itemId: 'it1', tipo: 'CREDIT', subtipo: 'CREDIT_CARD', nome: 'GOLD', apelido: '', numero: '3265', saldo: 4438.68, dono: 'MARIA TESTE', reservas: [],
          credito: { limite: 4870, disponivel: 431.32, vencimento: '', fechamento: '', minimo: 309.83, bandeira: 'MASTERCARD', nivel: 'GOLD' },
          faturas: [{ id: 'f1', vencimento: dia(5), fechamento: dia(-2), total: 1234.56, minimo: 200 }] }],
      investimentos: [{ id: 'inv1', itemId: 'it1', nome: 'CDB Liquidez', tipo: 'FIXED_INCOME', subtipo: 'CDB', saldo: 500, vencimento: '' }],
      novas: { acc1: { n: 3, nome: 'BANCO INTER' } } };
    if (pedido.acao === 'pluggy' && pedido.tipo === 'transacoes') corpo = { ok: true, transacoes: pedido.conta === 'acc1'
      ? [{ id: 'b1', data: dia(-1) + 'T15:00:00.000Z', desc: 'COMPRA MERCADINHO XYZ', raw: '', tipo: 'DEBIT', valor: -80, saldo: 900, status: 'POSTED', categoria: 'Groceries', cnae: '4711302' },
        { id: 'b2', data: dia(-3) + 'T12:00:00.000Z', desc: 'PAGAMENTO DE FATURA CARTAO INTER', raw: '', tipo: 'DEBIT', valor: -900, saldo: 980, status: 'POSTED' },
        { id: 'b3', data: dia(-4) + 'T12:00:00.000Z', desc: 'PIX ENVIADO', raw: '', tipo: 'DEBIT', valor: -34.95, status: 'POSTED', metodo: 'PIX', recebedor: 'UBER DO BRASIL' },
        { id: 'b4', data: dia(-4) + 'T12:00:00.000Z', desc: 'Crédito liberado - Pix No Crédito', raw: '', tipo: 'CREDIT', valor: 34.95, status: 'POSTED' },
        // Nomes escolhidos por terceiros não podem esconder gasto/receita como transferência.
        { id: 'b5', data: dia(-5) + 'T13:00:00.000Z', desc: 'PIX RECEBIDO', raw: '', tipo: 'CREDIT', valor: 120, status: 'POSTED', metodo: 'PIX', pagador: 'Credito Liberado Comercio Ltda' },
        { id: 'b6', data: dia(-5) + 'T18:00:00.000Z', desc: 'PIX ENVIADO', raw: '', tipo: 'DEBIT', valor: -120, status: 'POSTED', metodo: 'PIX', recebedor: 'Aluguel Imobiliaria Dummy' },
        { id: 'b7', data: dia(-5) + 'T19:00:00.000Z', desc: 'COMPRA FATURAMENTO DIGITAL LOJA', raw: '', tipo: 'DEBIT', valor: -45, status: 'POSTED', loja: 'Faturamento Digital Loja' },
        { id: 'b8', data: dia(-6) + 'T12:00:00.000Z', desc: 'PIX RECEBIDO', raw: '', tipo: 'CREDIT', valor: 200, status: 'POSTED', metodo: 'PIX', pagador: 'MARIA TESTE' },
        { id: 'b9', data: dia(-6) + 'T14:00:00.000Z', desc: 'COMPRA TESTE MARIA ACESSORIOS', raw: '', tipo: 'DEBIT', valor: -60, status: 'POSTED', loja: 'Teste Maria Acessorios' }]
      : [{ id: 'c1', data: dia(-2) + 'T00:00:00.000Z', desc: 'LOJA DE SAPATOS', raw: '', tipo: 'DEBIT', valor: 150, status: 'POSTED', parcela: 2, parcelas: 5, loja: 'Loja de Sapatos' },
        { id: 'c2', data: dia(-3) + 'T00:00:00.000Z', desc: 'PAGAMENTO RECEBIDO', raw: '', tipo: 'CREDIT', valor: 900, status: 'POSTED' },
        { id: 'c3', data: dia(-6) + 'T00:00:00.000Z', desc: 'ESTORNO PAGAMENTO LOJA X', raw: '', tipo: 'CREDIT', valor: 30, status: 'POSTED' },
        { id: 'c4', data: dia(-1) + 'T00:00:00.000Z', desc: 'LOJA DESCONHECIDA', raw: '', tipo: 'DEBIT', valor: 50, status: 'POSTED', loja: 'Loja Desconhecida' }] };
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(corpo) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('Bancos: ' + e.message));
  p.on('dialog', d => d.accept());
  // Um gasto em dinheiro, lançado à mão, com o mesmo valor de uma compra no cartão: não pode "engolir" a compra do banco.
  const dinheiro = { id: 'm-din', tipo: 'despesa', desc: 'Feira (dinheiro)', valor: 50, data: dia(-1), categoria: 'Mercado', banco: 'Dinheiro', meio: 'debito' };
  await p.addInitScript(`window.__email = 'ok@gmail.com'; window.__seed = { lancamentos: [['m-din', ${JSON.stringify(dinheiro)}]] };`);
  await p.goto(url);
  await p.click('text=Entrar com Google');
  // Ao abrir, importa sozinho (sem triagem): lançamentos já entram nas finanças.
  await p.waitForFunction(() => db.lancamentos.some(l => l.origem === 'pluggy:b1') && db.lancamentos.some(l => l.origem === 'pluggy:c1'));
  const merc = await p.evaluate(() => db.lancamentos.find(l => l.origem === 'pluggy:b1')), sap = await p.evaluate(() => db.lancamentos.find(l => l.origem === 'pluggy:c1'));
  confere(merc.banco === 'Inter' && merc.meio === 'debito' && sap.banco === 'Inter' && sap.meio === 'credito' && sap.titular === 'Maria' && sap.contaPluggy === 'acc2',
    'importa sozinho ao abrir, cada lançamento com seu banco/tipo/titular (cartão sem banco no nome herda o da conta)');
  confere(merc.categoria === 'Mercado' && merc.catBanco === 'Groceries', 'sem histórico, usa a categoria que o banco deu');
  await p.waitForFunction(() => db.lancamentos.some(l => l.origem === 'pluggy:b2') && db.lancamentos.some(l => l.origem === 'pluggy:c2'));
  confere(await p.evaluate(() => ['pluggy:b2', 'pluggy:c2'].every(o => !contaNoSaldo(db.lancamentos.find(l => l.origem === o)))),
    'pagamento da fatura (na conta e no cartão) vira transferência entre contas: as compras do cartão não contam duas vezes');
  await p.waitForFunction(() => ['pluggy:b3', 'pluggy:b4'].every(o => db.lancamentos.some(l => l.origem === o)));
  confere(await p.evaluate(() => ['pluggy:b3', 'pluggy:b4'].every(o => !contaNoSaldo(db.lancamentos.find(l => l.origem === o)))),
    'Pix no Crédito importado: o Pix da conta e o crédito liberado viram transferência');
  await p.waitForFunction(() => ['b5', 'b6', 'b7', 'b8', 'b9', 'c3'].every(o => db.lancamentos.some(l => l.origem === 'pluggy:' + o)));
  const contam = await p.evaluate(() => Object.fromEntries(['b5', 'b6', 'b7', 'b8', 'b9', 'c3'].map(o => [o, contaNoSaldo(db.lancamentos.find(l => l.origem === 'pluggy:' + o))])));
  confere(contam.b5 && contam.b6, 'Pix de quem tem "Crédito Liberado" no nome continua receita (e o Pix do mesmo valor continua gasto)');
  confere(contam.b7 && contam.c3, 'loja com "fatura" no nome e estorno com "pagamento" no texto continuam contando');
  confere(!contam.b8 && contam.b9, 'Pix de um de vocês vira transferência; compra numa loja com o mesmo nome continua gasto');
  await p.waitForFunction(() => db.lancamentos.some(l => l.origem === 'pluggy:c4'));
  confere(await p.evaluate(() => !db.lancamentos.find(l => l.id === 'm-din').origem), 'compra no cartão com o mesmo valor de um gasto em dinheiro entra separada (não é ligada a ele)');
  confere(sap.desc.includes('(2/5)') && sap.parcela === 2 && sap.parcelas === 5, 'parcela do cartão vem na descrição e guardada');
  confere(pedidos.filter(x => x.tipo === 'transacoes').every(x => x.marcar === true), 'avisa a ponte que buscou até hoje (o aviso diário recomeça dali)');
  confere(await p.evaluate(ps => { const cart = ps.filter(x => x.tipo === 'transacoes' && x.conta === 'acc2').pop(), conta = ps.filter(x => x.tipo === 'transacoes' && x.conta === 'acc1').pop();
    return cart.de <= somaDias(hoje(), -60) && conta.de === somaDias(hoje(), -30); }, pedidos), 'cartão: busca sempre os últimos 60 dias (as compras chegam atrasadas no Open Finance)');
  await p.evaluate(() => { const m = lerMemPluggy(); m.contas.acc2.ate = hoje(); gravarMemPluggy(m); });
  confere(await p.evaluate(() => sugestaoConta({ id: 'acc2', tipo: 'CREDIT' }, []).de === somaDias(hoje(), -60) && sugestaoConta({ id: 'acc1', tipo: 'BANK' }, []).de >= somaDias(hoje(), -30)), 'cartão continua olhando 60 dias mesmo depois de importar até hoje');
  await p.waitForSelector('.comp >> text=13 lançamentos do banco hoje');
  confere(await p.isVisible('.comp >> text=Fatura GOLD'), 'Início mostra o que entrou do banco e a fatura que vence logo');
  await p.click('.nav >> text=Finanças');
  await p.waitForSelector('.pl-bancos');
  const card = (await p.textContent('.pl-bancos')).replace(/\s/g, ' ');
  confere(card.includes('BANCO INTER') && card.includes('904,53') && card.includes('Casamento') && card.includes('Investimentos') && card.includes('1.404,53'),
    'mostra saldo real, caixinha e total nos bancos (conta + investimentos)');
  confere(card.includes('GOLD') && card.includes('1.234,56') && card.includes('91% do limite') && await p.locator('.pl-barra.alto').count() === 1,
    'cartão mostra a fatura, o vencimento e o limite usado (alerta acima de 80%)');
  // Agendar a fatura.
  await p.click('[data-a=pluggyAgendarFatura]');
  confere(await p.inputValue('#ag-form [name=valor]') === '1234.56' && await p.inputValue('#ag-form [name=inicio]') === dia(5), 'agendar fatura já vem com valor e vencimento');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => (db.agendados || []).some(a => a.pluggyConta === 'acc2' && a.desc === 'Fatura GOLD'));
  await p.waitForSelector('.pl-bancos >> text=Fatura já está nos lançamentos futuros');
  confere(true, 'fatura agendada fica marcada no cartão');
  // Parcelas que vêm por aí (Finanças).
  await p.click('.nav >> text=Finanças');
  await p.waitForSelector('.pl-parcelas');
  const parc = (await p.textContent('.pl-parcelas')).replace(/\s/g, ' ');
  confere(parc.includes('parcela 2 de 5') && parc.includes('faltam 3') && parc.includes('450,00'), 'Finanças mostra as parcelas que ainda vão cair');
  // Plano ligado à caixinha.
  await p.evaluate(() => { db.planos.push({ id: 'pc', tipo: 'casamento', nome: 'Casamento', dataAlvo: '', meta: 20000, notas: '', itens: [], tarefas: [],
    aportes: [{ id: 'a1', valor: 3000, data: hoje(), obs: '' }] }); salvar(); });
  await p.click('.nav >> text=Planos'); await p.click('.plano:has-text("Casamento")');
  await p.click('[data-a=pluggyLigar]');
  await p.click('#modal label:has-text("Casamento · ")');
  await p.click('#modal button.pri');
  await p.waitForSelector('.pl-fonte >> text=Ajustar guardado');
  await p.click('[data-a=pluggyAjustar]');
  await p.waitForFunction(() => guardado(plano('pc')) === 3100);
  confere(await p.isVisible('.pl-fonte >> text=bate com o guardado'), 'plano ligado à caixinha ajusta o guardado para o valor do banco');
  // Contas que se repetem (Lançamentos futuros).
  await p.evaluate(() => { [0, 1, 2, 3].forEach(k => db.lancamentos.push({ id: 'nf' + k, tipo: 'despesa', desc: 'Netflix', categoria: 'Assinaturas', valor: 55.9,
    data: mesDesloc(mesAtual(), -k) + '-05' })); salvar(); });
  await menuFin(p, 'agenda');
  await p.waitForSelector('.ag-sug >> text=Netflix');
  await p.click('.ag-sug [data-a=agSugerir]');
  confere(await p.inputValue('#ag-form [name=desc]') === 'Netflix' && await p.inputValue('#ag-form [name=valor]') === '55.9' && await p.isChecked('#ag-form input[name=repete][value=mensal]'),
    'sugere agendar o que se repete todo mês, já preenchido');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => db.agendados.some(a => a.desc === 'Netflix' && a.repete === 'mensal'));
  confere(!(await p.isVisible('.ag-sug >> text=Netflix')), 'depois de agendada, a sugestão some');
  await ctx.close();
}

// Lista de compras: adicionar vários de uma vez, seções, marcar como comprado e sugestões pelo histórico.
async function listaDeCompras(navegador, url, erros) {
  console.log('Lista de compras');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('compras: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  await p.evaluate(() => { db.compras.push({ id: 'cp-leite', nome: 'Leite', secao: 'Laticínios', qtd: '', naLista: false, compras: [somaDias(hoje(), -21), somaDias(hoje(), -14), somaDias(hoje(), -7)] });
    salvar(); render(); });
  await p.click('.nav >> text=Agenda');
  await p.click('.seg >> text=Compras');
  await p.waitForSelector('.compra-sug >> text=Leite');
  confere((await p.textContent('.compra-sug')).includes('toda semana'), 'sugere o que vocês costumam comprar e já está na hora (pelo intervalo entre as compras)');
  await p.fill('.compra-add input', '2 pão, banana x6, detergente');
  await p.press('.compra-add input', 'Enter');
  await p.waitForFunction(() => db.compras.filter(x => x.naLista).length === 3);
  const cs = await p.evaluate(() => Object.fromEntries(db.compras.map(x => [x.nome, x])));
  confere(cs['Pão'].qtd === '2' && cs['Pão'].secao === 'Padaria' && cs['Banana'].qtd === '6' && cs['Banana'].secao === 'Hortifrúti' && cs['Detergente'].secao === 'Limpeza',
    'adiciona vários de uma vez, com quantidade e seção do mercado');
  await p.click('[data-a=compraSug][data-v=cp-leite]');
  await p.waitForFunction(() => db.compras.find(x => x.id === 'cp-leite').naLista);
  await p.click('.compra-item:has-text("Pão") input[type=checkbox]');
  await p.waitForFunction(() => { const x = db.compras.find(c => c.nome === 'Pão'); return !x.naLista && x.compras.includes(hoje()); });
  confere(await p.isVisible('text=Comprados hoje (1)'), 'marcar tira da lista e guarda no histórico (dá para desfazer)');
  await p.click('.nav >> text=Início');
  confere(await p.isVisible('.comp >> text=Lista de compras · 3 itens'), 'o Início mostra a lista de compras nos compromissos');
  await ctx.close();
}

// Previsão do fim do mês, meta mensal dos planos e resumo da semana (para o Telegram).
async function previsaoEMetas(navegador, url, erros) {
  console.log('Previsão do mês, meta mensal dos planos e resumo da semana');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('previsão: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  const r = await p.evaluate(() => {
    for (let k = 1; k <= 20; k++) db.lancamentos.push({ id: 'd' + k, tipo: 'despesa', desc: 'Lanche', categoria: 'Alimentação', valor: 10, data: somaDias(hoje(), -k) });
    db.lancamentos.push({ id: 'fx', tipo: 'despesa', desc: 'Aluguel', categoria: 'Moradia', valor: 1500, data: somaDias(hoje(), -3), fixo: true });
    const fim = (() => { const [a, m] = mesAtual().split('-').map(Number); return new Date(a, m, 0).getDate(); })();
    db.agendados = [{ id: 'ag', tipo: 'despesa', desc: 'Internet', categoria: 'Contas', valor: 100, inicio: mesAtual() + '-' + String(fim).padStart(2, '0'), repete: 'nao', ate: '', feitos: {} }];
    db.planos.push({ id: 'pm', tipo: 'casamento', nome: 'Casamento', meta: 12000, dataAlvo: mesDesloc(mesAtual(), 6) + '-15', notas: '', itens: [], tarefas: [],
      aportes: [{ id: 'a1', valor: 1000, data: mesDesloc(mesAtual(), -1) + '-10', obs: '' }, { id: 'a2', valor: 500, data: mesAtual() + '-01', obs: '' }] });
    const sem = resumoSemana();
    // Rotina: Mercado em todos os 6 meses anteriores (R$ 300) e R$ 100 já gastos este mês; Lanche só nos últimos 20 dias (não é rotina).
    for (let k = 1; k <= 6; k++) db.lancamentos.push({ id: 'mc' + k, tipo: 'despesa', desc: 'Supermercado', categoria: 'Mercado', valor: 300, data: mesDesloc(mesAtual(), -k) + '-05' });
    db.lancamentos.push({ id: 'mc0', tipo: 'despesa', desc: 'Supermercado', categoria: 'Mercado', valor: 100, data: mesAtual() + '-01', meio: 'credito' });
    salvar(); render();
    return { prev: previsaoMes(), meta: metaDoMes(plano('pm')), sem };
  });
  confere(r.prev.confiavel && r.prev.rotina.length === 1 && r.prev.rotina[0].categoria === 'Mercado' && r.prev.rotina[0].tipico === 300 &&
    r.prev.rotina[0].jaFoi === 100 && r.prev.diaADia === 200 && r.prev.avulsas.some(x => x.categoria === 'Alimentação'),
    'rotina = categorias que aparecem todo mês nos últimos 6 meses; desconta o que já foi gasto nela este mês (inclusive no cartão)');
  confere(r.prev.aPagar === 100 && Math.abs(r.prev.previsto - (r.prev.agora - 100 - 200)) < 0.01, 'previsão = saldo até hoje − a pagar − rotina que ainda falta');
  await p.click('.nav >> text=Finanças');
  confere(await p.isVisible('.prev-card >> text=Previsão para o fim do mês'), 'Finanças mostra a previsão com o detalhe');
  await p.click('.prev-linha[data-v=pagar]');
  confere(await p.isVisible('#modal >> text=Internet'), 'tocar em "A pagar" mostra quais contas são');
  await p.click('#modal [data-a=fecharModal] >> nth=-1');
  await p.click('.prev-linha[data-v=dia]');
  await p.waitForSelector('#modal >> text=Gastos de rotina');
  confere(await p.isVisible('#modal >> text=já foi R$ 100,00 este mês'), 'o detalhe mostra o valor típico e o que já foi gasto no mês');
  await p.click('#modal [data-c=prevFora] >> nth=0');
  await p.waitForFunction(() => previsaoMes().diaADia === 0);
  confere(await p.isVisible('#modal >> text=Gastos de rotina'), 'marcar um gasto como fora da rotina tira ele da conta (e o detalhe continua aberto)');
  await p.click('#modal [data-c=prevFora]:checked');
  await p.waitForFunction(() => previsaoMes().diaADia === 200);
  await p.click('#modal [data-c=prevCat][data-v="Mercado"]');
  await p.waitForFunction(() => previsaoMes().diaADia === 0);
  confere(true, 'desmarcar uma categoria tira ela da rotina');
  await p.click('#modal summary');
  await p.click('#modal [data-c=prevCat][data-v="Mercado"]');
  await p.waitForFunction(() => previsaoMes().diaADia === 200);
  await p.click('#modal [data-a=fecharModal] >> nth=-1');
  confere(Math.abs(r.meta.alvo - 11000 / 6) < 0.01 && Math.abs(r.meta.falta - (11000 / 6 - 500)) < 0.01, 'meta do mês do plano = o que faltava no começo do mês ÷ meses até a data');
  await p.click('.nav >> text=Início');
  confere(await p.isVisible('.comp >> text=para Casamento') && await p.isVisible('.chip >> text=Fim do mês'), 'Início lembra quanto guardar este mês e mostra a previsão');
  // Busca de lançamentos (todos os meses).
  await p.click('.nav >> text=Finanças');
  await p.fill('#busca-lanc', 'alug');
  await p.waitForSelector('.busca-res >> text=1 resultado');
  confere(await p.isVisible('.movs >> text=Aluguel') && !(await p.isVisible('.movs >> text=Lanche')), 'busca pela descrição (sem acento, parte da palavra)');
  await p.fill('#busca-lanc', '10,00');
  await p.waitForSelector('.busca-res >> text=20 resultados');
  confere(await p.evaluate(() => document.activeElement.id === 'busca-lanc'), 'busca pelo valor, em todos os meses, sem perder o foco do campo');
  await p.click('[data-a=limparBusca]');
  confere(!(await p.isVisible('.busca-res')), 'limpar a busca volta ao extrato do mês');
  confere(r.sem.total === 1560 && r.sem.media === 35 && r.sem.cats[0].nome === 'Moradia' && r.sem.cats[1].nome === 'Alimentação' && r.sem.planos[0].nome === 'Casamento',
    'resumo da semana: total, média das 4 semanas anteriores, categorias e planos (vai para o Telegram no domingo)');
  await ctx.close();
}

// 🧹 Arrumar dados: fatura e Pix no Crédito contando duas vezes, nome do banco, duplicados e categorias repetidas.
async function arrumarDados(navegador, url, erros) {
  console.log('Arrumar dados');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('arrumar: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  await p.evaluate(() => {
    const L = (id, tipo, valor, data, banco, meio, desc, categoria, bruto) => db.lancamentos.push({ id, tipo, valor, data, banco, meio, desc, categoria, bruto: bruto || desc.toUpperCase(), titular: 'Gustavo' });
    L('c1', 'despesa', 300, '2026-10-10', 'Inter Crédito', 'credito', 'Loja', 'Compras');
    L('f1', 'despesa', 1000, '2026-11-05', 'Inter Debito', 'debito', 'Pagamento Fatura Cartão Inter', 'Cartão de crédito', 'Pagamento efetuado - Pagamento Fatura - Cartão');
    L('f2', 'receita', 1000, '2026-11-05', 'Inter Crédito', 'credito', 'Pagamento on line', 'Pagamento Fatura', 'PAGAMENTO ON LINE');
    L('p1', 'despesa', 34.95, '2026-10-28', 'Inter Debito', 'debito', 'Pix: Uber do Brasil', 'Transporte', 'Pix enviado - Uber do Brasil');
    L('p2', 'receita', 34.95, '2026-10-28', 'Inter Debito', 'debito', 'Pix no Crédito', 'Pix no Crédito', 'Crédito liberado - Pix No Crédito');
    L('p3', 'despesa', 34.95, '2026-10-28', 'Inter Crédito', 'credito', 'Pix cred a vista uber', 'Transporte', 'PIX CRED A VISTA UBER');
    L('t1', 'despesa', 18.65, '2026-11-25', 'Bradesco', 'debito', 'Padronizado Prioritarios I - Docto: 1102', 'Tarifas bancárias');
    L('t2', 'despesa', 18.65, '2026-11-25', 'Bradesco', 'debito', 'Padronizado Prioritarios I - Docto: 3112', 'Tarifas bancárias');
    L('x1', 'receita', 8.99, '2026-07-17', 'Inter Debito', 'debito', 'Pix: Kaue', 'Reembolso');
    L('x2', 'receita', 8.99, '2026-07-17', 'Inter Debito', 'debito', 'Pix: Rafael', 'Reembolso');
    L('r1', 'despesa', 10, '2026-09-01', 'Inter Debito', 'debito', 'Rifa', 'Rifas/ Apostas');
    L('r2', 'despesa', 20, '2026-09-02', 'Inter Debito', 'debito', 'Rifa 2', 'Rifas/Apostas');
    L('r3', 'despesa', 30, '2026-09-03', 'Inter Debito', 'debito', 'Rifa 3', 'Rifas/Apostas');
    // Casal de mentira (nome completo no banco) e um Pix para outra pessoa com o mesmo primeiro nome.
    db.pessoas = [{ id: 'ps-a', nome: 'Ana', nomeBanco: 'Ana Teste Lima' }, { id: 'ps-b', nome: 'Beto', nomeBanco: 'Roberto da Silva Prado' }];
    L('e1', 'despesa', 200, '2026-11-02', 'Inter Debito', 'debito', 'Pix: Ana Teste Lima', 'Contas de terceiros', 'Pix enviado: Ana Teste Lima');
    L('e2', 'receita', 150, '2026-11-03', 'Bradesco', 'debito', 'Pix recebido Roberto S Prado', 'Outros', 'PIX RECEBIDO ROBERTO S PRADO');
    L('e3', 'despesa', 40, '2026-11-04', 'Inter Debito', 'debito', 'Pix: Ana Maria Souza', 'Outros', 'Pix enviado: Ana Maria Souza');
    // Fatura de um cartão que não está no app: continua despesa (senão o gasto some).
    L('g1', 'despesa', 500, '2026-11-06', 'Bradesco', 'debito', 'Pagto fatura Nubank', 'Cartão de crédito', 'PAGTO FATURA CARTAO NUBANK');
    ['Pix no crédito', 'Pix entre contas', 'Pagamento da fatura'].forEach(s => registrarSub('Transferência entre contas', s));
    L('k1', 'despesa', 60, '2026-11-08', 'Inter Debito', 'debito', 'Transferência para conta própria', 'Transferência entre contas', 'PIX ENVIADO - CONTA PROPRIA');
    salvar(); render(); });
  await abrirMais(p, 'arrumar');
  await p.waitForSelector('h1:has-text("Arrumar dados")');
  const cat = id => p.evaluate(i => db.lancamentos.find(l => l.id === i).categoria, id);
  await p.click('[data-a=arrFatura]');
  confere(await cat('f1') === 'Transferência entre contas' && await cat('f2') === 'Transferência entre contas' && await cat('c1') === 'Compras',
    'pagamento da fatura (conta e cartão) vira transferência; as compras do cartão continuam');
  confere(await cat('g1') === 'Cartão de crédito' && (await p.textContent('.arr-grade')).includes('Nubank'), 'fatura de cartão que não está no app continua despesa (e a tela explica)');
  await p.click('[data-a=arrCasal]');
  confere(await cat('e1') === 'Transferência entre contas' && await cat('e2') === 'Transferência entre contas' && await cat('e3') === 'Outros',
    'Pix entre o casal vira transferência (pelo nome completo); outra pessoa com o mesmo primeiro nome não');
  const sub = id => p.evaluate(i => db.lancamentos.find(l => l.id === i).subcategoria, id);
  confere(await sub('f1') === 'Pagamento da fatura' && await sub('f2') === 'Pagamento da fatura' && await sub('e1') === 'Pix entre contas',
    'as correções já põem a subcategoria da transferência (fatura, entre contas)');
  // Texto do banco com "constructor"/"__proto__" não trava a importação.
  confere(await p.evaluate(() => { try { const r = Extrato.preparar([{ memo: 'Pix recebido: "Cp :00000000-ACME CONSTRUCTOR LTDA"', nome: '', tipo: 'receita', valor: 1, data: '2026-11-20', origem: 'k1x' },
    { memo: 'DEPOSITO __PROTO__', nome: '', tipo: 'receita', valor: 2, data: '2026-11-20', origem: 'k2x' }, { memo: 'Pix recebido: "Cp :00000000-MERCADO BOM"', nome: '', tipo: 'receita', valor: 3, data: '2026-11-20', origem: 'k3x' }], { lancamentos: [] });
    return r.length === 3 && r.every(i => typeof i.desc === 'string' && !/function|object/i.test(i.desc)) && /Constructor/.test(r[0].desc); } catch (e) { return false; } }),
    'nome com "constructor" ou "__proto__" no extrato não trava a importação');
  confere(await p.evaluate(() => { const r = Extrato.preparar([{ memo: 12345, nome: '', tipo: 'despesa', valor: 1, data: '2026-11-20', origem: 'q1' },
    { memo: 'Padaria', nome: '', tipo: 'despesa', valor: 2, data: '2026-11-20', origem: 'q2' }], { lancamentos: [] }); return r.length === 2 && r[1].desc.length > 0; }),
    'um movimento com problema não impede os outros do mesmo extrato');
  // OFX: "<STMTTRN>"/"<LEDGERBAL>" escrito dentro do texto de um movimento não cria movimento nem muda o saldo.
  confere(await p.evaluate(() => { const ofx = ['<OFX>', '<BANKTRANLIST>', '<STMTTRN>', '<TRNTYPE>CREDIT', '<DTPOSTED>20261120', '<TRNAMT>10.00', '<FITID>A1',
    '<MEMO>Pix recebido x<STMTTRN><DTPOSTED>20261125<TRNAMT>4999<FITID>FORJADO<MEMO>SALARIO x<LEDGERBAL><BALAMT>99999<DTASOF>20261130</LEDGERBAL>', '</STMTTRN>',
    '<STMTTRN>', '<TRNTYPE>DEBIT', '<DTPOSTED>20261121', '<TRNAMT>-5.00', '<FITID>A2', '<MEMO>Padaria', '</STMTTRN>', '</BANKTRANLIST>',
    '<LEDGERBAL>', '<BALAMT>105.00', '<DTASOF>20261130', '</LEDGERBAL>', '</OFX>'].join('\n');
    const r = Extrato.lerArquivo('x.ofx', ofx, { banco: 'Inter', meio: 'debito' }); return r.length === 2 && !r.some(i => /FORJADO/.test(i.origem)) && r.meta.saldoFinal === 105; }),
    'OFX: etiqueta escrita dentro do texto de um movimento não cria movimento falso nem troca o saldo');
  confere(await p.evaluate(() => fmtData('2026-11-20') === '20/11/2026' && fmtData('2026-11') === '11/2026' && fmtData('2026-11-20T10:00:00Z') === '20/11/2026' && fmtData('<img src=x>') === '' && fmtData(5) === ''),
    'datas na tela: só data de verdade é mostrada (texto estranho guardado num campo de data some)');
  confere(await p.evaluate(() => { const c = limparColecao('compras', [{ id: 'pz', nome: 'Pão', compras: ['2026-11-01', '<b>x</b>'] }]); const t = limparColecao('tarefas', [{ id: 'tz', titulo: 'a', vistos: { ab: '<i>', cd: '2026-11-02T10:00:00.000Z' } }]);
    return c[0].compras.length === 1 && t[0].vistos.ab === '' && t[0].vistos.cd.startsWith('2026'); }),
    'faxina na entrada: datas das compras e dos "vistos" das tarefas só aceitam data');
  confere(await p.evaluate(() => { const [t] = limparColecao('tarefas', [{ id: 'ty', titulo: 'a', data: ['<i>d'], hora: ['<i>h'], horaFim: ['<i>f'], ate: { x: '<i>' },
      mais: [{ hora: ['<i>m'] }], repete: 'x"><i>', planoId: ['<i>'] }]); const [a] = limparColecao('agendados', [{ id: 'ay', tipo: ['<i>'], ate: ['<i>g'], repete: 'mensal' }]);
    return t.data === '' && t.hora === '' && t.horaFim === '' && t.ate === '' && t.mais[0].hora === '' && t.repete === '' && !('planoId' in t) && a.ate === '' && a.tipo === 'despesa' && a.repete === 'mensal'; }),
    'faxina na entrada: id, data, hora e campos de lista fixa não aceitam lista/objeto nem texto estranho');
  confere(await p.evaluate(() => { const [l] = limparColecao('lancamentos', [{ id: 'lz', tipo: 'despesa', data: '2026-11-01', valor: 1, lote: 'x"><b id=pwn>' }, { id: 'lw', tipo: 'despesa', data: '2026-11-01', valor: 1, lote: uid() }]);
    return !('lote' in l) && estrelas(9) === '★★★★★' && estrelas(-2) === ''; }),
    'faxina: o lote da importação só aceita id; nota fora de 0–5 não quebra a tela de cotações');
  confere(await p.evaluate(() => { const [pl] = limparColecao('planos', [{ id: 'pq', nome: 'X', aportes: [{ id: 'a1', valor: 1, data: 20261101 }], dataAlvo: true }]);
    return pl.aportes[0].data === '' && pl.dataAlvo === ''; }), 'faxina: número ou verdadeiro/falso num campo de data vira vazio');
  confere(await p.evaluate(() => { const antes = vMais, aba0 = ui.aba; vMais = () => { throw new Error('dado estranho'); }; ui.aba = 'mais'; render(); const t = document.querySelector('#app').textContent; vMais = antes; ui.aba = aba0; render(); return t.includes('Esta tela não abriu'); }),
    'se uma tela quebrar por causa de um dado, aparece um aviso em vez de ficar em branco');
  confere(await p.evaluate(() => { const [pl] = limparColecao('planos', [{ id: 'p1x', nome: 'Viagem', dataAlvo: '2027-03-01', itens: 'x' }]); const [ct] = limparColecao('cotacoes', [{ id: 'c1x', nome: 'Buffet' }]);
    if (!Array.isArray(pl.itens) || !Array.isArray(pl.aportes) || !Array.isArray(ct.fornecedores)) return false; try { metaDoMes(pl); guardado(pl); return true; } catch (e) { return false; } }),
    'faxina: plano ou cotação sem as listas ganham listas vazias (o Início não quebra)');
  confere(await p.evaluate(() => { const t = limparTriagem({ itens: [], meta: { saldoFinal: 10, saldoData: '<img src=x id=pwnt>', geradoEm: '<b>', gerado: 5 } });
    return t.meta.saldoData === '' && t.meta.geradoEm === '' && !/<img|<b>/.test(infoExtrato(t.meta)) && !/<img/.test(infoExtrato({ saldoFinal: 1, saldoData: '<img src=x>' })); }),
    'triagem salva na nuvem: data do saldo e data do extrato só aceitam data (nada de HTML na tela)');
  confere(await p.evaluate(() => { const t = limparTriagem({ itens: [{ id: 'i1', tipo: 'despesa', valor: 1, data: '2026-11-01', avisos: 'texto' }] }); return Array.isArray(t.itens[0].avisos); }),
    'triagem salva na nuvem: avisos que não são lista viram lista vazia');
  confere(await p.evaluate(() => {
    const salvo = { t: ui.triagem, n: ui.naTriagem, a: ui.aba };
    ui.triagem = limparTriagem({ arquivo: 'x.ofx', banco: 'Inter', meio: 'debito', lote: 'l1', meta: { saldoFinal: 10, saldoData: '<iframe id=injSaldo srcdoc=x></iframe>' },
      itens: [{ id: 't0', tipo: 'despesa"><iframe id=injTipo></iframe><span class="', data: '2026-12-01', valor: 12.5, desc: 'X', categoria: 'Outros', bruto: 'X', estado: 'pendente', avisos: [] }] });
    ui.aba = 'extratos'; ui.naTriagem = true; render();
    const limpoNaTela = !document.querySelector('#injSaldo, #injTipo') && !!document.querySelector('.mov-ic.despesa');
    ui.triagem = salvo.t; ui.naTriagem = salvo.n; ui.aba = salvo.a; render(); return limpoNaTela; }),
    'triagem envenenada vinda da nuvem (tipo e data do saldo com HTML) abre sem criar nada na tela');
  confere(await p.evaluate(() => { const antes = localStorage.getItem('apg-cidades'), s0 = App.saindo; localStorage.removeItem('apg-cidades'); App.saindo = true;
    guardarCidades(); const gravou = localStorage.getItem('apg-cidades') !== null; App.saindo = s0; if (antes !== null) localStorage.setItem('apg-cidades', antes); return !gravou; }),
    'saindo da conta (inclusive em outra aba): a lista de cidades não volta para o aparelho');
  confere(await p.evaluate(() => Extrato.preparar([{ memo: 'Pix enviado: Ana Teste Lima', nome: '', tipo: 'despesa', valor: 77, data: '2026-11-20', origem: 'z1' }],
    { lancamentos: db.lancamentos, nomesCasa: nomesDaCasa() })[0].categoria === 'Transferência entre contas'), 'na importação, Pix para o casal já vem como transferência');
  await p.click('[data-a=arrPix]');
  confere(await cat('p1') === 'Transferência entre contas' && await cat('p2') === 'Transferência entre contas' && await cat('p3') === 'Transporte',
    'Pix no Crédito: o Pix da conta e o crédito liberado viram transferência; fica a compra no cartão');
  confere(await sub('p1') === 'Pix no crédito' && await sub('p2') === 'Pix no crédito', 'Pix no Crédito ganha a subcategoria "Pix no crédito"');
  await p.click('[data-a=arrSubs]');
  confere(await sub('k1') === 'Pix entre contas', 'transferência antiga sem subcategoria é preenchida pelo tipo (entre contas)');
  await p.click('[data-a=arrBancos]');
  confere(await p.evaluate(() => db.lancamentos.every(l => ['Inter', 'Bradesco'].includes(l.banco))), '"Inter Debito"/"Inter Crédito" viram "Inter" (o tipo continua guardado)');
  const dupTxt = await p.textContent('.arr-largo:not(.arr-cats-org)');
  confere(dupTxt.includes('Docto: 1102') && dupTxt.includes('Docto: 3112') && !dupTxt.includes('Pix: Kaue'), 'mostra possíveis duplicados (mesma conta, valor e dia), sem confundir Pix de pessoas diferentes');
  await p.click('[data-a=arrApagar][data-v=t2]');
  confere(await p.evaluate(() => !db.lancamentos.some(l => l.id === 't2')), 'dá para apagar o duplicado');
  await p.click('[data-a=arrJuntarCat][data-v="Rifas/Apostas"]');
  confere(await p.evaluate(() => db.lancamentos.filter(l => l.id.startsWith('r')).every(l => l.categoria === 'Rifas/Apostas')), 'junta categorias com o mesmo nome escrito diferente');
  confere(await p.isVisible('text=Nada a corrigir.') && await p.isVisible('text=Nenhum possível duplicado.'), 'depois de arrumar, a tela mostra que está tudo certo');
  await ctx.close();
}

// Categoria + subcategoria + classificação, e a tabela "Organizar" para limpar categorias.
async function gruposDeCategorias(navegador, url, erros) {
  console.log('Categoria, subcategoria, essencial/fútil e organizar categorias');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  await ctx.addInitScript(() => { window.TESTE_SEM_SUB = false; });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('subcategorias: ' + e.message));
  let respPrompt = '';
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? respPrompt : undefined));
  await p.goto(url);
  await p.evaluate(() => {
    db.categorias.push({ id: 'cat-del', nome: 'Alimentação - Delivery', tipo: 'despesa', emoji: '🍕' }, { id: 'cat-spot', nome: 'Spotify', tipo: 'despesa', emoji: '🎵' });
    [['Mercado', 300], ['Alimentação - Delivery', 100], ['Spotify', 22], ['Moradia', 1500]].forEach(([c, v], k) => db.lancamentos.push({ id: 'g' + k, tipo: 'despesa', desc: 'Gasto ' + k, categoria: c, valor: v, data: hoje() }));
    salvar(); render(); });
  const antes = await p.evaluate(() => listaCategorias().length);
  // Arrumar dados mostra a sugestão (sempre para categoria que já existe).
  await abrirMais(p, 'arrumar');
  const arr = (await p.textContent('.arr-cats-org')).replace(/\s+/g, ' ');
  confere(arr.includes('Mercado → Alimentação › Mercado') && arr.includes('Alimentação - Delivery → Alimentação › Delivery') && arr.includes('Spotify → Assinaturas › Spotify') && !arr.includes('Comida'),
    'Arrumar dados sugere categoria › subcategoria usando só categorias que já existem');
  await p.click('[data-a=organizarSugestao]');
  const linha = nome => p.locator(`#org-form .org-linha[data-nome="${nome}"]`);
  const val = async (nome, i) => (await linha(nome).locator('input, select').nth(i).inputValue());
  confere(await val('Alimentação - Delivery', 0) === 'Alimentação' && await val('Alimentação - Delivery', 1) === 'Delivery' && await val('Alimentação - Delivery', 2) === 'futil',
    'a tabela já abre com a sugestão: "Alimentação - Delivery" → Alimentação / Delivery / Fútil (3 campos)');
  confere(await p.evaluate(() => [...document.querySelectorAll('#org-form .org-linha')].every(l => l.querySelector('select[name^=c]')) &&
    ![...document.querySelectorAll('#org-form select[name^=c] option')].some(o => o.value === 'Comida')), 'a Categoria é escolhida numa lista fechada (só as que existem)');
  confere(await p.evaluate(() => listaCategorias().length) === antes, 'só sugerir não cria nenhuma categoria');
  // Não dá para mandar para uma categoria que também está saindo.
  await linha('Alimentação').locator('select').first().selectOption('Outros');
  await p.click('#modal button.pri');
  confere(await p.isVisible('#org-form') && await p.evaluate(() => db.lancamentos.find(l => l.id === 'g0').categoria === 'Mercado'), 'categoria que recebe outras não pode sair ao mesmo tempo');
  await linha('Alimentação').locator('select').first().selectOption('Alimentação');
  await linha('Alimentação').locator('input').first().fill('');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => db.lancamentos.find(l => l.id === 'g1').categoria === 'Alimentação');
  const r = await p.evaluate(() => ({ g0: db.lancamentos.find(l => l.id === 'g0'), g1: db.lancamentos.find(l => l.id === 'g1'), g2: db.lancamentos.find(l => l.id === 'g2'),
    nomes: listaCategorias().map(c => c.nome), subs: subsDe('Alimentação'), nat: naturezaDe('Alimentação', 'Delivery') }));
  confere(r.g0.categoria === 'Alimentação' && r.g0.subcategoria === 'Mercado' && r.g1.subcategoria === 'Delivery' && r.g2.categoria === 'Assinaturas' && r.g2.subcategoria === 'Spotify',
    'salvar muda os lançamentos para Categoria + Subcategoria');
  confere(!r.nomes.includes('Alimentação - Delivery') && !r.nomes.includes('Mercado') && !r.nomes.includes('Comida') && r.subs.join() === 'Delivery,Mercado' && r.nat === 'futil',
    'as categorias antigas saem da lista (limpeza) e as subcategorias ficam no cadastro com a classificação');
  // Sem uso e subcategoria pelo histórico.
  await p.evaluate(() => { db.lancamentos.push({ id: 'g8', tipo: 'despesa', desc: 'Mercado Bom Preço', categoria: 'Alimentação', valor: 80, data: hoje() }); salvar(); render(); });
  await p.click('[data-a=arrApagarCat][data-v="Compras"]');
  confere(await p.evaluate(() => !listaCategorias().some(c => c.nome === 'Compras')), 'Arrumar dados apaga categoria sem nenhum lançamento');
  await p.click('[data-a=arrSubs]');
  confere(await p.evaluate(() => db.lancamentos.find(l => l.id === 'g8').subcategoria === 'Mercado'), 'preenche a subcategoria pelo histórico/texto');
  await p.evaluate(() => { db.lancamentos = db.lancamentos.filter(l => l.id !== 'g8'); salvar(); });
  await p.click('.nav >> text=Finanças');
  const card = (await p.textContent('.fin-cats')).replace(/\s/g, ' ');
  confere(card.includes('Alimentação') && card.includes('400,00') && card.includes('Essencial') && card.includes('Fútil'), '"Para onde foi o dinheiro" por categoria, com essencial × fútil');
  await p.click('.fin-cats details.cat-g:has-text("Alimentação") summary');
  confere(await p.isVisible('.fin-cats .cat.sub >> text=Delivery'), 'abrir a categoria mostra as subcategorias');
  // Lançamento novo com subcategoria.
  await p.click('.fin-acoes [data-a=novoLanc]');
  await p.fill('#modal [name=valor]', '50'); await p.fill('#modal [name=desc]', 'iFood');
  await escolher(p, '#lanc-cat', 'Alimentação');
  const opcoes = () => p.evaluate(() => [...document.querySelectorAll('#modal select[name=subcategoria] option')].map(o => o.value).filter(v => v && v !== '__nova__').join());
  confere(await opcoes() === 'Delivery,Mercado', 'escolher a categoria mostra só as subcategorias cadastradas dela (lista, não texto)');
  await p.click('#modal button.pri');
  confere(await p.isVisible('#modal[open]') && !(await p.evaluate(() => db.lancamentos.some(l => l.desc === 'iFood'))), 'sem subcategoria não salva (obrigatória)');
  respPrompt = 'Padaria';
  await p.selectOption('#modal select[name=subcategoria]', '__nova__');
  confere(await opcoes() === 'Delivery,Mercado,Padaria' && await p.inputValue('#modal select[name=subcategoria]') === 'Padaria' && (await p.evaluate(() => subsDe('Alimentação').join())) === 'Delivery,Mercado,Padaria',
    '"＋ Cadastrar nova…" cadastra a subcategoria e já escolhe');
  await p.selectOption('#modal select[name=subcategoria]', 'Delivery');
  await p.click('#modal button.pri');
  await p.waitForFunction(() => db.lancamentos.some(l => l.desc === 'iFood' && l.categoria === 'Alimentação' && l.subcategoria === 'Delivery'));
  confere(await p.isVisible('.mov >> text=Alimentação › Delivery'), 'o extrato mostra Categoria › Subcategoria');
  await p.fill('#busca-lanc', 'delivery');
  await p.waitForSelector('.busca-res >> text=2 resultados');
  confere(true, 'a busca acha pela subcategoria');
  await p.click('[data-a=limparBusca]');
  confere(await p.evaluate(() => iniciarRevisao({ de: '', ate: '', categoria: 'Alimentação', subcategoria: 'Delivery' }) !== false && ui.revisao.ids.length === 2),
    'a revisão filtra por categoria e subcategoria');
  // Sem subcategoria: aparece no Início e no Arrumar dados; a revisão obriga a escolher.
  await p.evaluate(() => { ui.revisao = null; db.lancamentos.push({ id: 'g7', tipo: 'despesa', desc: 'Pão de queijo', categoria: 'Alimentação', valor: 12, data: hoje() }); salvar(); ui.aba = 'inicio'; render(); });
  confere(await p.isVisible('.comp:has-text("sem subcategoria")'), 'o Início avisa dos lançamentos sem subcategoria');
  await p.click('.comp:has-text("sem subcategoria")');
  await p.waitForSelector('#modal-body h2:has-text("Escolher subcategoria")');
  confere(/1 de \d+/.test(await p.textContent('#modal-body h2')), 'o aviso abre as subcategorias para escolher uma por uma');
  await p.click('#modal-body [data-a=fecharModal]');
  await p.evaluate(() => { ui.aba = 'arrumar'; render(); });
  await p.click('[data-a=arrSemSub][data-v="Alimentação"]');
  await p.click('[data-a=revConfirmar][data-v=g7]');
  confere(await p.evaluate(() => !db.lancamentos.find(l => l.id === 'g7').subcategoria && !ui.revisao.estado.g7), 'a revisão não confirma sem subcategoria');
  await p.selectOption('.rev select[data-f=subcategoria]', 'Padaria');
  await p.click('[data-a=revConfirmar][data-v=g7]');
  confere(await p.evaluate(() => db.lancamentos.find(l => l.id === 'g7').subcategoria === 'Padaria' && !lancsSemSub().some(l => l.id === 'g7')), 'escolhendo a subcategoria, confirma e some da lista de pendentes');
  confere(await p.evaluate(() => { db.lancamentos.push({ id: 'g9', tipo: 'despesa', desc: 'iFood', bruto: 'IFOOD *PEDIDO', categoria: 'Alimentação', subcategoria: 'Delivery', valor: 30, data: hoje() });
    const m = memoriaHistorico()({ tipo: 'despesa', bruto: 'IFOOD *PEDIDO', desc: 'x' }); return m.categoria === 'Alimentação' && m.subcategoria === 'Delivery'; }),
    'o histórico sugere categoria e subcategoria (mesmo texto do banco)');
  // Revisar por texto em todas as categorias e aplicar em todos de uma vez.
  await p.evaluate(() => {
    db.lancamentos.push({ id: 'h1', tipo: 'despesa', desc: 'Pix: Ana Xavier', categoria: 'Outros', valor: 10, data: hoje() },
      { id: 'h2', tipo: 'despesa', desc: 'Pix: Ana Xavier', categoria: 'Alimentação', subcategoria: 'Delivery', valor: 20, data: hoje() },
      { id: 'h3', tipo: 'receita', desc: 'Pix recebido', bruto: 'PIX RECEBIDO ANA XAVIER', categoria: 'Outros', valor: 30, data: hoje() });
    salvar(); ui.revisao = null; ui.aba = 'revisao'; render(); });
  await p.fill('form[data-f=revisaoInicio] [name=texto]', 'ana xavier');
  await p.check('form[data-f=revisaoInicio] [name=todas]');
  await p.click('[data-a=revPeriodo][data-v=tudo]');
  await p.click('form[data-f=revisaoInicio] button.pri');
  confere(await p.evaluate(() => ui.revisao && ui.revisao.ids.length === 3), 'revisar por texto em todas as categorias (descrição e texto do banco)');
  await p.fill('#rev-filtro', 'recebido');
  await p.waitForSelector('.rev-lote >> text=1 lançamento com "recebido"');
  confere(await p.locator('.tri.rev').count() === 1, 'dentro da tela, o filtro de texto mostra só os que batem');
  await p.fill('#rev-filtro', '');
  await p.waitForFunction(() => document.querySelectorAll('.tri.rev').length === 3);
  await p.click('.rev-lote-det summary');
  await escolher(p, '#rev-lote-cat', 'Transferência entre contas');
  await p.click('[data-a=revLote]');
  confere(await p.evaluate(() => ['h1', 'h2', 'h3'].every(id => { const l = db.lancamentos.find(x => x.id === id); return l.categoria === 'Transferência entre contas' && !l.subcategoria; })),
    'aplicar em todos de uma vez (categoria + subcategoria) a partir do texto');
  confere(await p.evaluate(() => { registrarSub('Transferência entre contas', 'Entre o casal'); const h = campoSub('name="x"', 'Transferência entre contas', '', '');
    return !h.includes('disabled') && !h.includes('required') && h.includes('Entre o casal'); }), 'transferência mostra as subcategorias cadastradas (sem obrigar)');
  await ctx.close();
}

async function roteiroEGastoReal(navegador, url, erros) {
  console.log('Roteiro da viagem (checklist, Agenda) e gasto real do plano');
  const ctx = await navegador.newContext();
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('roteiro: ' + e.message));
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'praias e volta' : undefined));
  await p.goto(url);
  const d = await p.evaluate(() => {
    db.pessoas = [{ id: 'pa', nome: 'Ana' }]; salvar();
    return { hj: hoje(), am: somaDias(hoje(), 1), antes: somaDias(hoje(), -10) };
  });
  await p.click('.nav >> text=Planos');
  await p.click('[data-a=colarPlano]');
  await p.fill('#modal textarea[name=texto]', JSON.stringify({ plano: { tipo: 'viagem', nome: 'Praia de moto', dataAlvo: d.hj,
    itens: [{ desc: 'Passeios', previsto: 1000 }],
    roteiro: [{ data: d.hj, titulo: 'viagem de ida', itens: [{ hora: '08:00', titulo: 'Café' }, { hora: '9h15', titulo: 'Bondinho', detalhe: 'Av. Atlântica, 6006' }] },
      { data: d.am, hora: '07:30', titulo: 'Praia cedo' }, { data: d.am, titulo: 'Fechar as malas' }] } }));
  await p.click('#modal button.pri');
  await p.waitForSelector('#rot-ag');
  confere(await p.locator('#rot-ag .gp-l').count() === 3, 'colar plano com roteiro oferece pôr na Agenda só o que tem hora');
  await p.click('#modal button.pri');
  confere(await p.evaluate(() => { const ts = db.tarefas.filter(t => t.roteiro); const pl = db.planos.find(x => x.nome === 'Praia de moto');
    return ts.length === 3 && ts.every(t => t.soLembrete && t.para[0] === 'pa' && pl.roteiro.find(r => r.id === t.roteiro.item).tarefaId === t.id) && ts.some(t => t.hora === '09:15' && t.obs.includes('6006')); }),
    'cada item com hora vira compromisso no Calendário (só lembrete, ligado ao roteiro)');
  confere(await p.locator('.rot-item').count() === 4 && (await p.textContent('.rot-dia.hoje summary')).includes('viagem de ida') && (await p.textContent('.rot-item.prox')).includes('Café'),
    'roteiro aparece por dia, com o nome do dia e o próximo item de hoje');
  await p.check('.rot-item:has-text("Café") input[data-c=rotFeito]');
  confere(await p.evaluate(() => db.tarefas.find(t => t.titulo === 'Café').feito) && (await p.textContent('.rot-item.prox')).includes('Bondinho'),
    'marcar no roteiro marca na Agenda e passa para o próximo');
  await p.click('.nav >> text=Início');
  confere((await p.textContent('.comp-card')).includes('09:15 · Bondinho'), 'Início mostra o próximo item do roteiro de hoje');
  await p.evaluate(() => { const t = db.tarefas.find(x => x.titulo === 'Bondinho'); t.feito = true; roteiroDaTarefa(t); });
  confere(await p.evaluate(() => db.planos.find(x => x.nome === 'Praia de moto').roteiro.find(r => r.titulo === 'Bondinho').feito), 'marcar na Agenda marca no roteiro');
  // Editar o item muda o compromisso; excluir tira da Agenda.
  await p.click('.comp-card >> text=Praia de moto');
  await p.click('.rot-txt:has-text("Praia cedo")');
  await p.fill('#modal [name=hora]', '07:00');
  await p.click('#modal button.pri');
  confere(await p.evaluate(() => db.tarefas.find(t => t.titulo === 'Praia cedo').hora === '07:00'), 'editar o item do roteiro muda o compromisso na Agenda');
  await p.click('.rot-txt:has-text("Praia cedo")');
  await p.click('#modal [data-a=rotApagar]');
  confere(await p.evaluate(() => !db.tarefas.some(t => t.titulo === 'Praia cedo')) && await p.locator('.rot-item').count() === 3, 'excluir o item tira o compromisso da Agenda');
  await p.click(`[data-a=rotNomeDia][data-v="${d.am}"]`);
  confere((await p.textContent('.rot-dia:not(.hoje) summary')).includes('praias e volta'), 'dá para dar nome ao dia');
  await p.click('[data-a=rotNovo] >> nth=-1');
  await p.fill('#modal [name=titulo]', 'Sorvete');
  await p.click('#modal button.pri');
  confere(await p.locator('.rot-item:has-text("Sorvete")').count() === 1, 'adicionar item no roteiro');

  // Gasto real: despesas dos dias da viagem (sem transferências), tirar o que não foi da viagem e incluir de outras datas.
  await p.evaluate(dd => {
    db.lancamentos.push({ id: 'g1', tipo: 'despesa', desc: 'Ingresso bondinho', categoria: 'Lazer', valor: 150, data: dd.hj },
      { id: 'g2', tipo: 'despesa', desc: 'Almoço na praia', categoria: 'Alimentação', valor: 80, data: dd.am },
      { id: 'g3', tipo: 'despesa', desc: 'Aluguel de casa', categoria: 'Moradia', valor: 1000, data: dd.hj },
      { id: 'g4', tipo: 'despesa', desc: 'Hospedagem Airbnb', categoria: 'Lazer', valor: 400, data: dd.antes },
      { id: 'g5', tipo: 'despesa', desc: 'Pix para a poupança', categoria: 'Transferência entre contas', valor: 999, data: dd.hj });
    salvar(); render();
  }, d);
  confere((await p.textContent('.gasto-plano')).includes('1.230,00') && (await p.textContent('.gasto-plano')).includes('Passou'), 'gasto real soma as despesas dos dias da viagem (sem transferência)');
  await p.click('[data-a=gpVer]');
  await p.uncheck('#modal .gp-l:has-text("Aluguel de casa") input');
  await p.fill('#gp-busca', 'airbnb');
  await p.waitForSelector('#gp-res .gp-l:has-text("Hospedagem Airbnb")');
  await p.click('#gp-res .gp-l:has-text("Hospedagem Airbnb") input');
  confere(await p.evaluate(() => { const pl = db.planos.find(x => x.nome === 'Praia de moto'); return pl.gastoFora.includes('g3') && pl.gastoMais.includes('g4') && gastoReal(pl).total === 630; }),
    'tirar um gasto que não foi da viagem e incluir um pago antes');
  await p.click('#modal [data-a=fecharModal] >> nth=-1');
  confere((await p.textContent('.gasto-plano')).includes('630,00') && (await p.textContent('.gasto-plano')).includes('Sobra') && (await p.textContent('.rot-dia.hoje summary')).includes('150,00'),
    'cartão mostra previsto × gasto e o gasto de cada dia no roteiro');
  confere(await p.evaluate(() => { const pl = db.planos.find(x => x.nome === 'Praia de moto'); return JSON.stringify(periodoPlano({ ...pl, dataFim: somaDias(hoje(), 5) })) === JSON.stringify({ ini: hoje(), fim: somaDias(hoje(), 5) }); }),
    'data final do plano define o fim do período');
  await ctx.close();
}

async function qualidadeDeVida(navegador, url, erros) {
  console.log('Qualidade de vida (desfazer, regras, limites, assinaturas, fatura, ponte, atalhos, arrastar)');
  const ctx = await navegador.newContext({ hasTouch: true });
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG = null;' }));
  await ctx.addInitScript(() => { window.TESTE_SEM_SUB = false; });
  const p = await ctx.newPage();
  p.on('pageerror', e => erros.push('qualidade: ' + e.message));
  p.on('dialog', d => d.accept());
  await p.goto(url);
  await p.evaluate(() => {
    db.categorias.push({ id: idPadrao('Alimentação'), nome: 'Alimentação', tipo: 'despesa', emoji: '🍔', subs: [{ nome: 'Mercado' }, { nome: 'Delivery' }] },
      { id: idPadrao('Moradia'), nome: 'Moradia', tipo: 'despesa', emoji: '🏠', subs: [{ nome: 'Internet' }, { nome: 'Aluguel' }] },
      { id: idPadrao('Assinaturas'), nome: 'Assinaturas', tipo: 'despesa', emoji: '📺', subs: [{ nome: 'Streaming' }] });
    const m = k => mesDesloc(mesAtual(), -k) + '-06';
    [3, 2, 1].forEach(k => db.lancamentos.push({ id: 'nf' + k, tipo: 'despesa', desc: 'Netflix', categoria: 'Assinaturas', subcategoria: 'Streaming', valor: 44.9, data: m(k) }));
    db.lancamentos.push({ id: 'nf0', tipo: 'despesa', desc: 'Netflix', categoria: 'Assinaturas', subcategoria: 'Streaming', valor: 51.9, data: hoje() },
      { id: 'q1', tipo: 'despesa', desc: 'Pão', categoria: 'Alimentação', valor: 10, data: hoje() },
      { id: 'q2', tipo: 'despesa', desc: 'Pizza', categoria: 'Alimentação', valor: 80, data: hoje() },
      { id: 'q3', tipo: 'despesa', desc: 'Unifique', bruto: 'PAGTO UNIFIQUE TELECOM', categoria: 'Outros', valor: 107.8, data: hoje() });
    versaoCats++; salvar(); render();
  });
  // Assinaturas: acha a Netflix e avisa do aumento.
  confere(await p.isVisible('.comp:has-text("Netflix aumentou")'), 'assinatura que subiu de preço aparece no Início (44,90 → 51,90)');
  await p.click('.comp:has-text("Netflix aumentou")');
  await p.waitForSelector('#modal-body h2:has-text("Minhas assinaturas")');
  confere((await p.textContent('#modal-body')).includes('subiu de'), 'a lista de assinaturas mostra o valor e o aumento');
  await p.keyboard.press('Escape');
  await p.evaluate(() => render());
  confere(!(await p.isVisible('.comp:has-text("Netflix aumentou")')), 'depois de ver, o aviso do aumento some');
  // Subcategorias em sequência: escolhe, salva e vai para o próximo; "Pular" termina.
  await p.click('.comp:has-text("sem subcategoria")');
  await p.waitForSelector('#modal-body h2:has-text("1 de")');
  const primeiro = await p.evaluate(() => (lancsSemSub().sort((a, b) => b.data.localeCompare(a.data))[0] || {}).id);
  await p.evaluate(() => { const s = $('#modal-body select[name=subcategoria]'); s.value = [...s.options].map(o => o.value).find(v => v && !v.startsWith('＋') && !/nova/i.test(v)); });
  await p.click('#modal-body button.pri');
  await p.waitForSelector('#modal-body h2:has-text("2 de")');
  confere(await p.evaluate(id => !!db.lancamentos.find(l => l.id === id).subcategoria, primeiro), 'subcategorias em sequência: salva e já mostra o próximo');
  await p.click('#modal-body [data-a=psPular]');
  await p.waitForTimeout(100);
  // Regras: "texto contém UNIFIQUE → Moradia › Internet", aplicada também no que já existe.
  await p.evaluate(() => { if (modal.open) fecharModal(); modalRegras({ texto: 'unifique', categoria: 'Moradia', sub: 'Internet' }); });
  await p.click('#modal-body button.pri');
  await p.waitForFunction(() => db.lancamentos.find(l => l.id === 'q3').categoria === 'Moradia');
  confere(await p.evaluate(() => db.lancamentos.find(l => l.id === 'q3').subcategoria === 'Internet' && memoriaHistorico()({ tipo: 'despesa', desc: 'Outra', bruto: 'DEB UNIFIQUE 123' }).categoria === 'Moradia'),
    'regra de categoria vale para os lançamentos antigos e para os próximos (antes do histórico)');
  await p.waitForSelector('#modal-body .regras-lista');
  confere((await p.textContent('#modal-body')).includes('unifique'), 'a regra aparece na lista de regras');
  await p.keyboard.press('Escape');
  // Limites por categoria: 90% avisa no Início e aparece em Finanças.
  await p.evaluate(() => { cadastroDe('Alimentação').limite = 100; salvar(); ui.aba = 'inicio'; render(); });
  confere(await p.isVisible('.comp:has-text("Alimentação: 90% do limite")') && await p.isVisible('.mudou >> text=90% do limite'), 'limite: avisa ao passar de 80% (compromissos e "o que mudou")');
  await p.click('.nav >> text=Finanças');
  confere(/90,00 de R\$\s100,00/.test(await p.textContent('.lim-card')), 'Finanças mostra os limites do mês com a barra');
  await p.evaluate(() => { const c = db.categorias.find(x => x.nome === 'Alimentação'); salvarCategoria(infoCat('Alimentação'), false, { nome: 'Alimentação', tipo: 'despesa', emoji: '🍔', subn0: 'Mercado', subn1: 'Delivery' }); });
  confere(await p.evaluate(() => infoCat('Alimentação').limite === 100), 'editar a categoria não perde o limite nem as regras');
  // Desfazer: apagar um lançamento mostra "Desfazer" e ele volta.
  await p.evaluate(() => { ui.aba = 'financas'; ui.mes = mesAtual(); render(); });
  await p.click('.mov:has-text("Pizza") [data-a=apagarLanc]');
  await p.waitForSelector('#desfazer.on');
  confere(!(await p.evaluate(() => db.lancamentos.some(l => l.id === 'q2'))), 'apagou o lançamento');
  await p.click('#desfazer button');
  confere(await p.evaluate(() => db.lancamentos.some(l => l.id === 'q2' && l.valor === 80)), '"Desfazer" traz o lançamento de volta');
  // Arrastar para a esquerda (celular) apaga, com "Desfazer".
  await p.evaluate(() => render());
  const box = await p.locator('.mov:has-text("Pão")').first().boundingBox();
  await p.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y), t = (cx) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: y });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(x)], changedTouches: [t(x)] }));
    for (const dx of [-20, -60, -120]) el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [t(x + dx)], changedTouches: [t(x + dx)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(x - 120)] }));
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await p.waitForFunction(() => !db.lancamentos.some(l => l.id === 'q1'));
  confere(await p.isVisible('#desfazer.on'), 'arrastar para a esquerda no extrato apaga (com "Desfazer")');
  await p.click('#desfazer button');
  // Atalhos: N abre um gasto novo, ? mostra a ajuda.
  await p.evaluate(() => document.activeElement?.blur());
  await p.keyboard.press('n');
  confere(await p.isVisible('#modal-body form') && (await p.textContent('#modal-body')).toLowerCase().includes('despesa'), 'atalho N abre um gasto novo');
  await p.keyboard.press('Escape');
  await p.keyboard.press('?');
  confere(await p.isVisible('#modal-body h2:has-text("Atalhos")'), 'atalho ? mostra a lista de atalhos');
  await p.keyboard.press('Escape');
  const mesAntes = await p.evaluate(() => ui.mes); await p.keyboard.press('ArrowLeft');
  confere(await p.evaluate(m => ui.mes === mesDesloc(m, -1), mesAntes), 'seta ← volta um mês em Finanças');
  // Fatura do cartão: compara o total da Pluggy com as compras lançadas entre os fechamentos.
  const fat = await p.evaluate(() => {
    const f1 = somaDias(hoje(), -40), f2 = somaDias(hoje(), -10);
    db.lancamentos.push({ id: 'cc1', tipo: 'despesa', desc: 'Loja', categoria: 'Outros', valor: 100, data: somaDias(hoje(), -20), banco: 'Inter', meio: 'credito', titular: 'Ana', contaPluggy: 'cc' },
      { id: 'cc2', tipo: 'receita', desc: 'Pagamento on line', categoria: TRANSF, valor: 500, data: somaDias(hoje(), -15), banco: 'Inter', meio: 'credito', titular: 'Ana', contaPluggy: 'cc' });
    const c = { id: 'cc', tipo: 'CREDIT', faturas: [{ id: 'b2', fechamento: f2, vencimento: somaDias(f2, 7), total: 150 }, { id: 'b1', fechamento: f1, vencimento: somaDias(f1, 7), total: 90 }] };
    const r = conferenciasFatura(c)[0];
    cacheBancos = { contas: [c], em: Date.now() };
    return { r, html: linhaConfereFatura(c) };
  });
  confere(fat.r.banco === 150 && fat.r.noApp === 100 && fat.r.dif === 50 && fat.html.includes('faltam'), 'conferência da fatura: banco 150 × app 100 = faltam 50 (pagamento da fatura não conta)');
  // Conta corrente do cartão: mostra as compras do mês e a fatura, não um "saldo" negativo.
  await p.evaluate(() => { ui.aba = 'contas'; ui.conta = chaveConta(db.lancamentos.find(l => l.id === 'cc1')); ui.mes = somaDias(hoje(), -20).slice(0, 7); render(); });
  confere((await p.textContent('.hero')).includes('Compras no cartão'), 'Conta corrente do cartão mostra "Compras no cartão" em vez de saldo');
  // Ponte desatualizada: aviso com o passo a passo; some quando a ponte nova responde.
  await p.evaluate(() => { registrarVersaoPonte({ ok: true }); ui.aba = 'inicio'; render(); });
  confere(await p.isVisible('.comp:has-text("Atualize a ponte")'), 'ponte antiga (sem versão): o Início pede para atualizar');
  await p.click('.comp:has-text("Atualize a ponte")');
  confere((await p.textContent('#modal-body')).includes('autorizarDrive'), 'o passo a passo da ponte aparece');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { registrarVersaoPonte({ ok: true, versaoPonte: PONTE_ESPERADA }); render(); });
  confere(!(await p.isVisible('.comp:has-text("Atualize a ponte")')), 'com a ponte nova, o aviso some');
  await ctx.close();
}

(async () => {
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${servidor.address().port}/`;
  const navegador = await chromium.launch();
  // Os testes de antes da subcategoria não escolhem uma: desliga a obrigação (o teste das subcategorias liga de volta).
  const novoCtx = navegador.newContext.bind(navegador);
  navegador.newContext = async (...a) => { const c = await novoCtx(...a); await c.addInitScript(() => { window.TESTE_SEM_SUB = true; }); return c; };
  const erros = [];
  let codigo = 0;
  try {
    // SO=nomeDaFuncao roda só uma parte (para depurar); sem SO, roda tudo.
    if (process.env.SO) { await eval(process.env.SO)(navegador, url, erros); if (erros.length) throw new Error(erros.join('\n')); console.log('\nParte certa ✅'); await navegador.close(); servidor.close(); process.exit(process.exitCode || 0); }
    await modoLocal(navegador, url, erros);
    await importacaoExtrato(navegador, url, erros);
    await revisaoEContas(navegador, url, erros);
    await lancamentosFuturos(navegador, url, erros);
    await modoNuvem(navegador, url, erros);
    await triagemEntreAparelhos(navegador, url, erros);
    await cidadesPlanilha(navegador, url, erros);
    await calendarioTarefas(navegador, url, erros);
    await modelosCategoria(navegador, url, erros);
    await cotacoesFornecedores(navegador, url, erros);
    await preencherComIA(navegador, url, erros);
    await buscarDoBanco(navegador, url, erros);
    await bancosECartoes(navegador, url, erros);
    await listaDeCompras(navegador, url, erros);
    await previsaoEMetas(navegador, url, erros);
    await arrumarDados(navegador, url, erros);
    await gruposDeCategorias(navegador, url, erros);
    await roteiroEGastoReal(navegador, url, erros);
    await qualidadeDeVida(navegador, url, erros);
    if (erros.length) throw new Error('Erros de JavaScript na página:\n' + erros.join('\n'));
    console.log('\nTudo certo ✅');
  } catch (e) {
    console.error('\n' + e.message);
    codigo = 1;
  }
  await navegador.close();
  servidor.close();
  process.exit(codigo);
})();
