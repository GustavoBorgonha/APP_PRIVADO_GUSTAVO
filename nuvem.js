// Login com Google + sincronização em tempo real (Firebase).
// Só é ativado quando firebase-config.js está preenchido.
const cfg = window.FIREBASE_CONFIG;
const App = window.App;
const COLECOES = ['lancamentos', 'planos'];

// JSON com chaves ordenadas, para comparar objetos de forma estável.
const estavel = v => JSON.stringify(v, (k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(c => [c, x[c]])) : x);

if (cfg && cfg.apiKey) {
  iniciar().catch(e => {
    console.error(e);
    App.mostrarLogin('Não foi possível conectar. Verifique sua internet e recarregue a página. (' + (e.message || e) + ')');
  });
}

async function iniciar() {
  // Cópia fixa do Firebase 10.12.2 dentro do app (vendor/firebase): ninguém troca o código no caminho.
  const url = new URL('vendor/firebase/', location.href).href;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(url + 'firebase-app.js'), import(url + 'firebase-auth.js'), import(url + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  // Cache local: o app continua funcionando sem internet e sincroniza depois.
  const fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });

  const EXTRAS = ['categorias', 'agendados', 'tarefas', 'pessoas', 'cotacoes', 'compras'];   // coleções que podem ainda não estar nas regras do Firebase
  const enviado = { lancamentos: new Map(), planos: new Map(), categorias: new Map(), agendados: new Map(), tarefas: new Map(), pessoas: new Map(), cotacoes: new Map(), compras: new Map() }; // id -> JSON já sincronizado
  let escutas = [];

  App.entrar = () => A.signInWithPopup(auth, new A.GoogleAuthProvider()).catch(e => {
    if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') App.mostrarLogin('Erro ao entrar: ' + e.message);
  });
  // Limpa o aparelho: para as escutas, apaga tudo o que o app guardou no navegador (menos o visual: panda e olho) e a
  // cópia dos dados da nuvem (cache do Firebase), e recarrega. Roda em toda saída: botão "Sair", login revogado ou
  // recusado pelas regras, ou outra conta entrando neste navegador. Assim a próxima pessoa não vê nada da casa.
  const MANTER = ['apg-panda', 'apg-oculto'];
  let limpando = false;
  async function limparAparelho(msg) {
    if (limpando) return; limpando = true; App.saindo = true;
    escutas.forEach(u => u()); escutas = [];
    try { Object.keys(localStorage).filter(k => k.startsWith('apg-') && !MANTER.includes(k)).forEach(k => localStorage.removeItem(k)); }
    catch (e) { /* sem armazenamento */ }
    if (msg) try { sessionStorage.setItem('apg-msg-login', msg); } catch (e) { /* sem armazenamento */ }
    try { if (F.terminate) await F.terminate(fs); if (F.clearIndexedDbPersistence) await F.clearIndexedDbPersistence(fs); } catch (e) { console.error(e); }
    location.reload();   // começa do zero, com o Firebase limpo
  }
  // E-mail da última conta que o servidor do Firebase aceitou neste aparelho (só para ela o cache local vale).
  const verificado = () => { try { return localStorage.getItem('apg-verificado') || ''; } catch (e) { return ''; } };

  // Sair: se ainda houver algo sem enviar (sem internet), pergunta antes.
  App.sair = async () => {
    const enviou = await Promise.race([F.waitForPendingWrites ? F.waitForPendingWrites(fs).then(() => true, () => true) : Promise.resolve(true),
      new Promise(r => setTimeout(() => r(false), 4000))]);
    if (!enviou && !confirm('Ainda há alterações que não chegaram à nuvem (sem internet?). Se sair agora, elas se perdem. Sair mesmo assim?')) { App.saindo = false; return; }
    escutas.forEach(u => u()); escutas = [];
    await A.signOut(auth);
    return limparAparelho();
  };

  // Envia só o que mudou desde a última sincronização.
  // As categorias vão num lote separado: se as regras ainda não aceitarem, os lançamentos não são afetados.
  App.sincronizar = db => {
    gravar(COLECOES, db, e => { console.error(e); alert('Não foi possível salvar na nuvem: ' + e.message); });
    EXTRAS.forEach(c => { if (!App.semNuvem[c]) gravar([c], db, e => App.semExtraNaNuvem(c, e)); });
  };
  function gravar(colecoes, db, erro) {
    const ops = [];
    for (const c of colecoes) {
      if (!Array.isArray(db[c])) continue;
      const atuais = new Map(db[c].map(x => [x.id, estavel(x)]));
      for (const [id, j] of atuais) if (enviado[c].get(id) !== j) ops.push(b => b.set(F.doc(fs, c, id), JSON.parse(j)));
      for (const id of enviado[c].keys()) if (!atuais.has(id)) ops.push(b => b.delete(F.doc(fs, c, id)));
      enviado[c] = atuais;
    }
    for (let i = 0; i < ops.length; i += 400) {
      const lote = F.writeBatch(fs);
      ops.slice(i, i + 400).forEach(op => op(lote));
      lote.commit().catch(erro);
    }
  }

  // Triagem de extrato em andamento: um documento só (triagens/atual), compartilhado entre os aparelhos.
  const refTriagem = F.doc(fs, 'triagens', 'atual');
  App.salvarTriagem = t => {
    const op = t
      ? F.setDoc(refTriagem, { dados: JSON.parse(JSON.stringify(t)), em: Date.now(), por: App.usuario?.email || '' })
      : F.deleteDoc(refTriagem);
    op.catch(e => App.semTriagemNaNuvem(e));
  };

  A.onAuthStateChanged(auth, u => {
    escutas.forEach(parar => parar()); escutas = [];
    if (!u) {
      if (limpando) return;   // já está limpando e vai recarregar
      // A sessão acabou sem o botão "Sair" (login revogado, conta desativada, regras recusaram): limpa igual.
      if (App.usuario && !App.saindo) { limparAparelho(App.msgLogin); return; }
      App.usuario = null; App.idToken = null;
      let m = ''; try { m = sessionStorage.getItem('apg-msg-login') || ''; sessionStorage.removeItem('apg-msg-login'); } catch (e) { /* sem armazenamento */ }
      App.mostrarLogin(m || undefined); return;
    }
    const email = String(u.email || '').toLowerCase();
    // Outra conta neste navegador: apaga o que era da anterior antes de escutar qualquer coisa.
    if (verificado() && verificado() !== email) { limparAparelho(); return; }
    // O cache do aparelho só é mostrado para a conta que o servidor já aceitou aqui; para as outras, espera o servidor.
    const jaVerificado = verificado() === email;
    const opc = { includeMetadataChanges: !jaVerificado };
    const confiavel = snap => {
      if (!(snap.metadata && snap.metadata.fromCache)) { if (verificado() !== email) try { localStorage.setItem('apg-verificado', email); } catch (e) { /* sem armazenamento */ } return true; }
      return verificado() === email;
    };
    App.usuario = { nome: u.displayName || '', email: u.email };
    // Prova de login para a ponte da planilha de cidades (Apps Script confere com o Firebase).
    App.idToken = () => u.getIdToken();
    App.carregando();
    const recebido = {};
    let negado = false;
    App.triagemSemNuvem = null; App.semNuvem = {};
    EXTRAS.forEach(c => {
      let recebeu = false;
      escutas.push(F.onSnapshot(F.collection(fs, c), opc, snap => {
        if (!confiavel(snap)) return;
        const docs = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        const novo = new Map(docs.map(x => [x.id, estavel(x)]));
        const eco = recebeu && novo.size === enviado[c].size && [...novo].every(([id, j]) => enviado[c].get(id) === j);
        enviado[c] = novo; recebeu = true;
        if (!eco) App.receberExtra(c, docs);
      }, e => App.semExtraNaNuvem(c, e)));
    });
    escutas.push(F.onSnapshot(refTriagem, opc, snap => { if (confiavel(snap)) App.receberTriagem(snap.exists() ? snap.data().dados : null); },
      e => App.semTriagemNaNuvem(e)));
    COLECOES.forEach(c => escutas.push(F.onSnapshot(F.collection(fs, c), opc, snap => {
      if (!confiavel(snap)) return;
      const docs = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      const novo = new Map(docs.map(x => [x.id, estavel(x)]));
      // Eco do que este aparelho acabou de gravar: a tela já está certa, não precisa redesenhar.
      const eco = recebido[c] && novo.size === enviado[c].size && [...novo].every(([id, j]) => enviado[c].get(id) === j);
      enviado[c] = novo;
      recebido[c] = true;
      if (eco) return;
      App.receber(c, docs, COLECOES.every(k => recebido[k]));
    }, e => {
      console.error(e);
      if (negado) return; negado = true;
      App.msgLogin = e.code === 'permission-denied'
        ? `O e-mail ${u.email} não está autorizado a acessar este app.`
        : 'Erro ao carregar os dados: ' + e.message;
      // Recusado pelas regras (saiu da lista de acesso): apaga tudo deste aparelho. Outro erro (internet, cota do
      // Firebase): só desconecta, sem apagar o que ainda não foi enviado — o cache fica preso a esta conta (apg-verificado).
      if (e.code === 'permission-denied') {
        try { sessionStorage.setItem('apg-msg-login', App.msgLogin); } catch (x) { /* sem armazenamento */ }
        limparAparelho(App.msgLogin); A.signOut(auth).catch(() => {});
      } else { App.saindo = true; A.signOut(auth).finally(() => { App.saindo = false; }); }
    })));
  });
}
