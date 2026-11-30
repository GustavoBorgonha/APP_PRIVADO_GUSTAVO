/* ---------- 🏦 Bancos (Pluggy / Open Finance, conector MeuPluggy) ----------
   Só leitura. A ponte do Apps Script (acao "pluggy") lê na Pluggy:
   - tipo "contas": conexões, contas (saldo, caixinhas, cartão com limite/faturas), investimentos e as "novas"
     (quantas transações chegaram desde a última busca, contadas pelo aviso diário das 9h);
   - tipo "transacoes": transações de uma conta num período (marcar: true = o aviso diário recomeça a contar daqui).
   Transações viram itens de extrato e entram na mesma triagem do OFX/CSV: nada é lançado sem "Confirmar".
   origem = "pluggy:<id>" (buscar de novo não duplica).
   Aparelho: "apg-pluggy" (por conta: banco, titular e até que dia já buscou) e "apg-pluggy-cache" (último retrato das
   contas, para os cartões do Início/Finanças/Planos; atualiza a cada 30 min ou no 🔄). */

const pluggyPronta = () => App.modo === 'nuvem' && !!cfgCidades().url;
const pluggyEstado = { contas: null, itens: [], carregando: false };
const PLUGGY_VALIDADE = 30 * 60 * 1000;

function lerMemPluggy() { try { return JSON.parse(localStorage.getItem('apg-pluggy')) || {}; } catch (e) { return {}; } }
function gravarMemPluggy(m) { try { localStorage.setItem('apg-pluggy', JSON.stringify(m)); } catch (e) { /* sem armazenamento */ } }
let cacheBancos = (() => { try { return JSON.parse(localStorage.getItem('apg-pluggy-cache')) || null; } catch (e) { return null; } })();
function gravarCacheBancos(c) { cacheBancos = c; try { localStorage.setItem('apg-pluggy-cache', JSON.stringify(c)); } catch (e) { /* sem armazenamento */ } }

function botaoPluggy(cls = 'btn') {
  return pluggyPronta() ? `<button class="${cls}" data-a="pluggyBuscar">🏦 Buscar do banco</button>` : '';
}

const TIPO_CONTA_PLUGGY = { CHECKING_ACCOUNT: 'Conta corrente', SAVINGS_ACCOUNT: 'Poupança', CREDIT_CARD: 'Cartão de crédito' };
const nomeContaPl = c => c.apelido || c.nome || TIPO_CONTA_PLUGGY[c.subtipo] || 'Conta';
const rotuloConta = c => `${nomeContaPl(c)}${c.numero ? ' · ' + c.numero : ''}`;
const fmtQuando = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
const msgErroPonte = e => /fetch|network|load failed|abort/i.test(e.message) ? 'Sem conexão com a ponte do Google. Tente de novo.' : e.message;

// Banco pelo nome da conta ("BANCO INTER" → Inter); cartão sem banco no nome ("GOLD") herda o da conta do mesmo item.
function bancoDaConta(c, contas = []) {
  const acha = x => { const t = semAcentoApp(`${x.nome} ${x.apelido}`); return Extrato.BANCOS.find(b => t.includes(semAcentoApp(b))) || ''; };
  return acha(c) || contas.filter(x => x.itemId === c.itemId && x !== c).map(acha).find(Boolean) || '';
}
function sugestaoConta(c, contas) {
  const lembrado = (lerMemPluggy().contas || {})[c.id] || {};
  const primeiro = (c.dono || '').split(' ')[0];
  return {
    banco: lembrado.banco || bancoDaConta(c, contas),
    titular: lembrado.titular || (primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : '') || App.usuario?.nome?.split(' ')[0] || '',
    // Continua de onde parou (com 5 dias de folga para o que entrou atrasado); a 1ª vez, os últimos 30 dias.
    de: lembrado.ate ? somaDias(lembrado.ate, -5) : somaDias(hoje(), -30),
    ate: lembrado.ate || '',
  };
}

/* ---------- retrato das contas (cache) ---------- */
async function carregarBancos(forcar) {
  if (!pluggyPronta() || pluggyEstado.carregando) return cacheBancos;
  if (!forcar && cacheBancos && Date.now() - cacheBancos.em < PLUGGY_VALIDADE) return cacheBancos;
  pluggyEstado.carregando = true;
  try {
    const j = await chamarPonte({ acao: 'pluggy', tipo: 'contas' }, 60000);
    gravarCacheBancos({ em: Date.now(), itens: j.itens || [], contas: j.contas || [], investimentos: j.investimentos || [], novas: j.novas || {}, erro: '' });
  } catch (e) {
    // Guarda o erro com a hora, para não ficar tentando a cada tela (tenta de novo em 30 min ou no 🔄).
    gravarCacheBancos({ ...(cacheBancos || { itens: [], contas: [], investimentos: [], novas: {} }), em: Date.now(), erro: msgErroPonte(e) });
    if (forcar) throw e;
  } finally {
    pluggyEstado.carregando = false;
    if (['inicio', 'financas', 'extratos', 'planos'].includes(ui.aba)) renderSeguro();
  }
  return cacheBancos;
}
const pluggyConfigurada = () => cacheBancos && !/Falta configurar a Pluggy|desatualizada/.test(cacheBancos.erro || '');
function pedirBancosSeVelho() {
  if (pluggyPronta() && !pluggyEstado.carregando && (!cacheBancos || Date.now() - cacheBancos.em > PLUGGY_VALIDADE)) setTimeout(() => carregarBancos(), 0);
}

/* ---------- buscar transações (uma conta ou todas) ---------- */
async function modalPluggy() {
  if (!pluggyPronta()) return alert('A busca no banco precisa do login e da ponte do Google (Apps Script) configurada.');
  if (!podeTrocarTriagem()) return;
  abrirModal(`<h2>🏦 Buscar do banco</h2><p class="muted">Procurando suas contas na Pluggy…</p>
    <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Cancelar</button></div>`);
  try {
    await carregarBancos(true);
    if (cacheBancos.erro) throw new Error(cacheBancos.erro);
  } catch (e) {
    if (!modal.open) return;
    abrirModal(`<h2>🏦 Buscar do banco</h2><p class="ia-status erro">${esc(msgErroPonte(e))}</p>
      <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Fechar</button></div>`);
    return;
  }
  pluggyEstado.contas = cacheBancos.contas; pluggyEstado.itens = cacheBancos.itens;
  if (modal.open) formPluggy();
}
function podeTrocarTriagem() {
  return !(ui.triagem && ui.triagem.itens.some(i => i.estado === 'pendente')) ||
    confirm(`Você tem uma triagem em andamento (${ui.triagem.arquivo}).\n\nBuscar do banco descarta os pendentes dela. Os já confirmados continuam salvos.\n\nContinuar?`);
}
function avisosConexoes(itens) {
  return itens.map(it => {
    const ok = it.status === 'UPDATED' && !it.erro;
    return `<p class="${ok ? 'muted small' : 'tri-aviso'}" style="margin:0">${ok ? '✓' : '⚠️'} ${esc(it.conector || 'Conexão')}${it.atualizado ? ' · atualizado em ' + fmtQuando(it.atualizado) : ''}${ok ? '' : ` · ${esc(it.erro || it.status)}. Se precisar, reconecte o banco no Meu Pluggy (meu.pluggy.ai).`}</p>`;
  }).join('');
}

function formPluggy() {
  const contas = pluggyEstado.contas || [], mem = lerMemPluggy(), m = mem.contas || {}, novas = cacheBancos?.novas || {};
  if (!contas.length) {
    abrirModal(`<h2>🏦 Buscar do banco</h2>${avisosConexoes(pluggyEstado.itens)}
      <p class="muted">Nenhuma conta encontrada. Confira se os bancos estão conectados no Meu Pluggy e se o Item ID está certo no Apps Script.</p>
      <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Fechar</button></div>`);
    return;
  }
  const ultima = contas.find(c => c.id === mem.ultima) || contas[0];
  abrirModal(`
    <h2>🏦 Buscar do banco</h2>
    <form class="form" data-f="modal" id="pluggy-form">
      <div class="full pluggy-itens">${avisosConexoes(pluggyEstado.itens)}</div>
      ${contas.length > 1 ? `<div class="full pluggy-todas"><button type="button" class="btn pri" data-pl="todas">⚡ Buscar todas as contas</button>
        <small class="muted">Cada conta continua de onde parou. Tudo numa triagem só.</small></div>` : ''}
      <div class="full"><span class="rotulo">${contas.length > 1 ? 'Ou só uma conta' : 'Conta'}</span><div class="escolhas pluggy-contas">
        ${contas.map(c => `<label class="escolha"><input type="radio" name="conta" value="${esc(c.id)}" ${c === ultima ? 'checked' : ''}>
          <span><b>${c.tipo === 'CREDIT' ? '💳' : '🏦'} ${esc(rotuloConta(c))}${novas[c.id]?.n ? ` <span class="pl-novas">${novas[c.id].n} nova${novas[c.id].n > 1 ? 's' : ''}</span>` : ''}</b><small>${esc(TIPO_CONTA_PLUGGY[c.subtipo] || c.tipo)}${c.dono ? ' · ' + esc(c.dono) : ''}${typeof c.saldo === 'number' ? ' · ' + (c.tipo === 'CREDIT' ? 'usado ' : 'saldo ') + din(c.saldo) : ''}${m[c.id]?.ate ? ' · buscado até ' + fmtData(m[c.id].ate) : ''}</small></span></label>`).join('')}
      </div></div>
      <label>Banco<input name="banco" list="bancos-pl" required autocomplete="off" placeholder="Ex.: Inter, Bradesco"></label>
      <datalist id="bancos-pl">${Extrato.BANCOS.map(b => `<option value="${b}">`).join('')}</datalist>
      <label>De quem é a conta<input name="titular" list="titulares-pl" required autocomplete="off" placeholder="Ex.: Gustavo, Conjunta"></label>
      <datalist id="titulares-pl">${titulares().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Desde<input name="de" type="date" required></label>
      <label>Até<input name="ate" type="date" required value="${hoje()}"></label>
      <p class="muted small full" style="margin:0">As transações vão para a triagem: você confere e confirma cada uma. O que já foi lançado (pelo extrato ou numa busca anterior) aparece marcado.</p>
      <p class="ia-status full" hidden></p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Buscar esta conta</button></div>
    </form>`, d => { buscarPluggy(d); return false; });
  const f = $('#pluggy-form');
  const preencher = () => {
    const c = contas.find(x => x.id === f.querySelector('input[name=conta]:checked')?.value); if (!c) return;
    const s = sugestaoConta(c, contas);
    f.banco.value = s.banco; f.titular.value = s.titular; f.de.value = s.de;
  };
  f.addEventListener('change', e => { if (e.target.name === 'conta') preencher(); });
  f.addEventListener('click', e => { if (e.target.closest('[data-pl=todas]')) buscarTodas(); });
  preencher();
}

function statusForm(msg, erro) {
  const st = $('#pluggy-form .ia-status'); if (!st) return;
  st.hidden = !msg; st.textContent = msg; st.classList.toggle('erro', !!erro);
}
function travarForm(sim, texto) {
  $('#pluggy-form')?.querySelectorAll('button.pri').forEach(b => { b.disabled = sim; if (texto && b.dataset.pl === undefined) b.textContent = sim ? texto : 'Buscar esta conta'; });
}

// Busca as transações de uma conta e devolve os itens já preparados para a triagem.
async function transacoesDaConta(conta, opc, de, ate) {
  const j = await chamarPonte({ acao: 'pluggy', tipo: 'transacoes', conta: conta.id, de, ate, marcar: ate >= hoje() }, 90000);
  const todas = j.transacoes || [], efetivadas = todas.filter(t => t.status !== 'PENDING');
  const lidos = efetivadas.map((t, i) => itemDaPluggy(t, i, conta));
  const itens = lidos.length ? Extrato.preparar(lidos, { ...opc, lancamentos: db.lancamentos, meuNome: App.usuario?.nome, categorias: listaCategorias().map(c => c.nome) }) : [];
  const porOrigem = new Map(lidos.map(x => [x.origem, x]));
  itens.forEach(i => {
    const x = porOrigem.get(i.origem) || {};
    // Parcela do cartão na descrição ("Loja (2/10)") e guardada para a tela de parcelas.
    if (x.parcela) { i.parcela = x.parcela; i.parcelas = x.parcelas; if (i.estado !== 'duplicado' && !i.desc.includes(`(${x.parcela}/${x.parcelas})`)) i.desc += ` (${x.parcela}/${x.parcelas})`; }
    if (x.catBanco) i.catBanco = x.catBanco;
    if (x.cnae) i.cnae = x.cnae;
    i.contaPluggy = conta.id;
    // Sem histórico nem regra (ficou "Outros"): usa a categoria que o banco/Pluggy deu, se existir no app.
    if (i.estado !== 'duplicado' && i.categoria === 'Outros') { const c = categoriaDoBanco(x, i.tipo); if (c) i.categoria = c; }
  });
  const agora = new Date();
  const meta = { agencia: '', conta: conta.numero || '', geradoEm: hoje(), geradoHora: agora.toTimeString().slice(0, 5),
    saldoFinal: conta.tipo === 'BANK' && typeof conta.saldo === 'number' ? conta.saldo : null, saldoData: conta.tipo === 'BANK' ? hoje() : '' };
  return { itens, meta, pendentes: todas.length - efetivadas.length };
}
function lembrarConta(conta, opc, ate) {
  const mem = lerMemPluggy();
  mem.ultima = conta.id;
  mem.contas = { ...(mem.contas || {}), [conta.id]: { banco: opc.banco, titular: opc.titular, ate: [ate, (mem.contas || {})[conta.id]?.ate || ''].sort().pop() } };
  gravarMemPluggy(mem);
  if (cacheBancos?.novas?.[conta.id]) { delete cacheBancos.novas[conta.id]; gravarCacheBancos(cacheBancos); }
}
function abrirTriagemPluggy(triagem, pendentes) {
  fecharModal();
  ui.triagem = triagem;
  ui.naTriagem = true; ui.aba = 'extratos'; ui.plano = null;
  if (pendentes) setTimeout(() => alert(`${pendentes} transação(ões) ainda pendente(s) no banco ficaram de fora: busque de novo depois que forem efetivadas.`), 50);
  salvar(); render();
}

async function buscarPluggy(d) {
  const conta = (pluggyEstado.contas || []).find(c => c.id === d.conta);
  if (!conta) return;
  if (d.de > d.ate) return statusForm('"Desde" precisa ser antes de "Até".', true);
  travarForm(true, 'Buscando…'); statusForm('Buscando as transações…');
  try {
    const opc = { banco: d.banco.trim(), meio: conta.tipo === 'CREDIT' ? 'credito' : 'debito', titular: d.titular.trim() };
    const r = await transacoesDaConta(conta, opc, d.de, d.ate);
    if (!r.itens.length) return statusForm(r.pendentes ? `Só há ${r.pendentes} transação(ões) pendente(s) nesse período: elas entram quando o banco efetivar.` : 'Nenhuma transação nesse período.', true);
    lembrarConta(conta, opc, d.ate);
    abrirTriagemPluggy({ arquivo: `Pluggy · ${rotuloConta(conta)} (${fmtData(d.de)} a ${fmtData(d.ate)})`, ...opc, itens: r.itens, lote: uid(), em: hoje(), meta: r.meta }, r.pendentes);
  } catch (e) {
    statusForm(msgErroPonte(e), true);
  } finally { travarForm(false, 'Buscando…'); }
}

// Todas as contas de uma vez: cada uma do ponto em que parou; uma triagem só, com banco/titular em cada item.
async function buscarTodas() {
  const contas = pluggyEstado.contas || [];
  const semBanco = contas.filter(c => !sugestaoConta(c, contas).banco);
  if (semBanco.length) return statusForm(`Escolha "${rotuloConta(semBanco[0])}" na lista e busque ela uma vez sozinha, para eu saber de que banco é.`, true);
  travarForm(true, 'Buscando…');
  const itens = [], erros = []; let pendentes = 0;
  try {
    for (const [k, c] of contas.entries()) {
      statusForm(`Buscando ${nomeContaPl(c)} (${k + 1} de ${contas.length})…`);
      const s = sugestaoConta(c, contas), opc = { banco: s.banco, meio: c.tipo === 'CREDIT' ? 'credito' : 'debito', titular: s.titular };
      try {
        const r = await transacoesDaConta(c, opc, s.de, hoje());
        pendentes += r.pendentes;
        r.itens.forEach(i => { i.id = `c${k}-${i.id}`; i.titular = opc.titular; i.meta = r.meta; i.contaRot = `${opc.banco} · ${nomeContaPl(c)}`; itens.push(i); });
        lembrarConta(c, opc, hoje());
      } catch (e) { erros.push(`${nomeContaPl(c)}: ${msgErroPonte(e)}`); }
    }
    if (!itens.length) return statusForm(erros.length ? erros.join(' · ') : 'Nenhuma transação nova nas contas.', !!erros.length);
    itens.sort((a, b) => b.data.localeCompare(a.data));
    if (erros.length) setTimeout(() => alert('Algumas contas não vieram:\n' + erros.join('\n')), 80);
    abrirTriagemPluggy({ arquivo: `Pluggy · todas as contas (${fmtData(hoje())})`, banco: 'Várias contas', meio: '', titular: '', varias: true,
      itens, lote: uid(), em: hoje(), meta: {} }, pendentes);
  } finally { travarForm(false, 'Buscando…'); }
}

/* ---------- conversão de uma transação da Pluggy ---------- */
// Data da Pluggy (ISO) → dia em Brasília. Meia-noite UTC exata = data sem horário (usa o próprio dia).
function diaPluggy(iso) {
  if (!iso) return '';
  if (/T00:00:00(\.0+)?Z$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  return isNaN(d) ? String(iso).slice(0, 10) : d.toLocaleDateString('sv', { timeZone: 'America/Sao_Paulo' });
}
function horaPluggy(iso) {
  if (!iso || /T00:00:00(\.0+)?Z$/.test(iso) || !/T\d/.test(iso)) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const h = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return h === '00:00' ? '' : h;
}
// Uma transação da Pluggy no formato que o Extrato.preparar entende (o mesmo do OFX/CSV).
function itemDaPluggy(t, i, conta) {
  const tipo = t.tipo === 'CREDIT' ? 'receita' : 'despesa';
  const bruto = String(t.raw || t.desc || '').trim();
  const outro = tipo === 'despesa' ? t.recebedor : t.pagador;
  const metodo = String(t.metodo || '').toUpperCase();
  // Monta no formato do Inter (Tipo: "detalhe") para a descrição sair "Pix: Fulano" / "Loja".
  let memo = bruto;
  if (outro && /PIX|TED|DOC/.test(metodo)) memo = `${metodo === 'PIX' ? 'Pix' : metodo} ${tipo === 'despesa' ? 'enviado' : 'recebido'}: "${outro}"`;
  else if (t.loja) memo = `Compra: "${t.loja}"`;
  const doc = String((tipo === 'despesa' ? t.docRecebedor : t.docPagador) || '').replace(/\D/g, '');
  return {
    origem: 'pluggy:' + t.id, data: diaPluggy(t.data), hora: horaPluggy(t.quando) || horaPluggy(t.data),
    valor: Math.abs(Number(t.valor) || 0), tipo, memo, nome: outro || t.loja || '',
    // O CPF/CNPJ da outra parte vai junto do texto, para os detalhes do cartão da triagem mostrarem.
    bruto: doc && !bruto.includes(doc) ? `${bruto} ${doc}` : bruto,
    saldoBanco: conta.tipo === 'BANK' && typeof t.saldo === 'number' ? t.saldo : null,
    seq: typeof t.ordem === 'number' ? t.ordem : i,
    dataCompra: t.compra ? diaPluggy(t.compra) : '',
    parcela: t.parcelas > 1 && t.parcela ? t.parcela : null, parcelas: t.parcelas > 1 && t.parcela ? t.parcelas : null,
    catBanco: t.categoria || t.ramo || '', cnae: t.cnae || '',
  };
}
// Categoria da Pluggy (em inglês) → categoria do app, quando existe com esse nome.
const CAT_PLUGGY = [
  [/grocer|supermarket/, 'Mercado'], [/eating|restaurant|food|delivery|bakery|coffee/, 'Alimentação'],
  [/taxi|ride|gas station|fuel|parking|transport|toll|vehicle|automotive|bicycle/, 'Transporte'],
  [/pharmac|drugstore|health|hospital|clinic|dentist|optic|medical/, 'Saúde'], [/educat|school|course|universit|book/, 'Educação'],
  [/streaming|digital service|subscription|software/, 'Assinaturas'],
  [/leisure|entertain|cinema|sport|gym|fitness|travel|accommodation|airline|airport|ticket|games/, 'Lazer'],
  [/electric|water|utilit|telecom|internet|mobile|phone|^gas$/, 'Contas'], [/rent|housing|condominium|mortgage/, 'Moradia'],
  [/personal care|beauty|barber|hair|cosmetic/, 'Cuidados pessoais'], [/credit card payment/, 'Cartão de crédito'],
  [/bank fee|fees|interest|tariff/, 'Tarifas bancárias'], [/shopping|clothing|electronic|houseware|department|pet|gift/, 'Compras'],
];
const CAT_PLUGGY_RECEITA = [[/salary|wage|payroll/, 'Salário'], [/refund|reimburs|cashback/, 'Reembolso'], [/investment income|interest|yield|dividend/, 'Rendimentos']];
function categoriaDoBanco(x, tipo) {
  const txt = semAcentoApp(x.catBanco || '');
  if (!txt || /transfer/.test(txt)) return '';
  const achou = (tipo === 'receita' ? CAT_PLUGGY_RECEITA : CAT_PLUGGY).find(([re]) => re.test(txt));
  return achou && nomesCats(tipo).includes(achou[1]) ? achou[1] : '';
}

/* ---------- Início: bancos, cartões e investimentos ---------- */
const faturaAtual = c => {
  const fs = (c.faturas || []).filter(f => f.vencimento >= hoje()).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  if (fs.length) return fs[0];
  const cr = c.credito || {};
  return cr.vencimento && cr.vencimento >= hoje() ? { vencimento: cr.vencimento, total: c.saldo, minimo: cr.minimo, aberta: true } : null;
};
const usoLimite = c => { const cr = c.credito || {}; return cr.limite ? Math.max(0, Math.min(1, (cr.limite - (cr.disponivel ?? cr.limite)) / cr.limite)) : null; };
const faturaAgendada = (c, f) => (db.agendados || []).some(a => a.inicio === f.vencimento && a.pluggyConta === c.id);

function cartaoBancos() {
  if (!pluggyPronta()) return '';
  pedirBancosSeVelho();
  const cb = cacheBancos;
  if (!cb || !pluggyConfigurada() || (!cb.contas.length && !cb.erro)) return '';
  const bancos = cb.contas.filter(c => c.tipo === 'BANK'), cartoes = cb.contas.filter(c => c.tipo === 'CREDIT');
  const novas = Object.values(cb.novas || {}).reduce((t, x) => t + (x.n || 0), 0);
  const invest = (cb.investimentos || []).filter(v => typeof v.saldo === 'number' && v.saldo > 0);
  const totalBancos = soma(bancos, c => c.saldo || 0) + soma(invest, v => v.saldo);
  const linhaBanco = c => `<div class="pl-linha"><span>🏦 ${esc(nomeContaPl(c))}<small>${esc(TIPO_CONTA_PLUGGY[c.subtipo] || 'Conta')}${c.investidoAuto ? ' · ' + din(c.investidoAuto) + ' rendendo automático' : ''}</small></span><b>${din(c.saldo || 0)}</b></div>
    ${(c.reservas || []).map(r => `<div class="pl-linha pl-sub"><span>🐷 ${esc(r.nome)}<small>caixinha</small></span><b>${din(r.valor)}</b></div>`).join('')}`;
  const linhaCartao = c => {
    const f = faturaAtual(c), u = usoLimite(c), cr = c.credito || {};
    return `<div class="pl-cartao">
      <div class="pl-linha"><span>💳 ${esc(nomeContaPl(c))}${cr.bandeira ? `<small>${esc(cr.bandeira)}${c.numero ? ' · final ' + esc(c.numero) : ''}</small>` : ''}</span>
        <b>${f ? din(f.total || 0) : din(c.saldo || 0)}</b></div>
      <small class="muted">${f ? `${f.aberta ? 'Fatura atual' : 'Fatura'} vence ${fmtData(f.vencimento)}${f.minimo ? ' · mínimo ' + din(f.minimo) : ''}` : 'Usado no cartão'}</small>
      ${u !== null ? `<div class="pl-barra ${u >= 0.8 ? 'alto' : ''}"><i style="width:${(u * 100).toFixed(0)}%"></i></div>
        <small class="muted">${(u * 100).toFixed(0)}% do limite usado · disponível ${din(cr.disponivel || 0)} de ${din(cr.limite)}</small>` : ''}
      ${f && f.total ? (faturaAgendada(c, f) ? '<small class="muted">📅 Fatura já está nos lançamentos futuros</small>'
        : `<button class="link" data-a="pluggyAgendarFatura" data-v="${esc(c.id)}">📅 Agendar o pagamento da fatura</button>`) : ''}
    </div>`;
  };
  return `<div class="card pl-bancos">
    <div class="topo secao"><h2>🏦 Bancos e cartões</h2><button class="link" data-a="pluggyAtualizar" title="Buscar os dados de novo">${pluggyEstado.carregando ? 'Atualizando…' : '🔄 ' + (cb.em ? fmtQuando(new Date(cb.em).toISOString()) : '')}</button></div>
    ${cb.erro ? `<p class="tri-aviso" style="margin:0 0 10px">⚠️ ${esc(cb.erro)}</p>` : ''}
    ${novas ? `<div class="pl-novas-faixa"><span>🔔 <b>${novas} transaç${novas === 1 ? 'ão nova' : 'ões novas'}</b> no banco para revisar</span><button class="btn pri mini" data-a="pluggyTodas">Buscar</button></div>` : ''}
    ${bancos.map(linhaBanco).join('')}
    ${invest.length ? `<details class="pl-invest"><summary><span>📈 Investimentos<small>${invest.length} aplicaç${invest.length === 1 ? 'ão' : 'ões'}</small></span><b>${din(soma(invest, v => v.saldo))}</b></summary>
      ${invest.map(v => `<div class="pl-linha pl-sub"><span>${esc(v.nome)}<small>${esc(v.subtipo || v.tipo || '')}${v.vencimento ? ' · vence ' + fmtData(v.vencimento) : ''}</small></span><b>${din(v.saldo)}</b></div>`).join('')}</details>` : ''}
    ${bancos.length || invest.length ? `<div class="pl-linha total"><span>Total nos bancos</span><b>${din(totalBancos)}</b></div>` : ''}
    ${cartoes.map(linhaCartao).join('')}
  </div>`;
}

function agendarFatura(id) {
  const c = (cacheBancos?.contas || []).find(x => x.id === id), f = c && faturaAtual(c);
  if (!f) return;
  modalAgenda(null, { tipo: 'despesa', desc: `Fatura ${nomeContaPl(c)}`, categoria: nomesCats('despesa').includes('Cartão de crédito') ? 'Cartão de crédito' : 'Outros',
    valor: Math.round((f.total || 0) * 100) / 100, inicio: f.vencimento, repete: 'nao', ate: '', pluggyConta: c.id });
}

/* ---------- Finanças: parcelas que vêm por aí ---------- */
// Compras parceladas já lançadas: a última parcela vista de cada compra diz quantas faltam (uma por mês).
function parcelasFuturas() {
  const compras = new Map();
  db.lancamentos.filter(l => l.tipo === 'despesa').forEach(l => {
    let n = l.parcela, tot = l.parcelas;
    const m = /\((\d{1,2})\/(\d{1,2})\)\s*$/.exec(l.desc || '');
    if (!n && m) { n = +m[1]; tot = +m[2]; }
    if (!n || !tot || n >= tot) return;
    const nome = String(l.desc).replace(/\s*\(\d{1,2}\/\d{1,2}\)\s*$/, '');
    const chave = `${chaveMov(nome)}|${l.valor.toFixed(2)}|${tot}|${l.titular || ''}`;
    const atual = compras.get(chave);
    if (!atual || n > atual.n) compras.set(chave, { nome, valor: l.valor, n, tot, mes: l.data.slice(0, 7), categoria: l.categoria });
  });
  const porMes = {};
  compras.forEach(c => { for (let k = 1; k <= c.tot - c.n; k++) { const m = mesDesloc(c.mes, k); if (m >= mesAtual()) (porMes[m] = porMes[m] || []).push({ ...c, parcelaDoMes: c.n + k }); } });
  return { compras: [...compras.values()], porMes };
}
function cartaoParcelas() {
  const { compras, porMes } = parcelasFuturas();
  const meses = Object.keys(porMes).sort().slice(0, 6);
  if (!meses.length) return '';
  const max = Math.max(...meses.map(m => soma(porMes[m], x => x.valor)));
  const ativas = compras.filter(c => c.tot > c.n).sort((a, b) => (b.tot - b.n) * b.valor - (a.tot - a.n) * a.valor);
  return `<div class="card pl-parcelas"><h2>💳 Parcelas que vêm por aí</h2>
    <p class="muted small" style="margin:-6px 0 12px">Compras parceladas já lançadas: o que ainda vai cair nos próximos meses.</p>
    ${meses.map(m => { const v = soma(porMes[m], x => x.valor); return `<div class="pl-mes"><span>${NOMES_MES[+m.slice(5) - 1].slice(0, 3)}/${m.slice(2, 4)}</span><div class="pl-barra"><i style="width:${(v / max * 100).toFixed(0)}%"></i></div><b>${din(v)}</b></div>`; }).join('')}
    <details style="margin-top:10px"><summary class="muted small">${ativas.length} compra${ativas.length === 1 ? '' : 's'} parcelada${ativas.length === 1 ? '' : 's'} · ${din(soma(ativas, c => (c.tot - c.n) * c.valor))} no total</summary>
      ${ativas.map(c => `<div class="pl-linha pl-sub"><span>${esc(c.nome)}<small>parcela ${c.n} de ${c.tot} · faltam ${c.tot - c.n}</small></span><b>${din(c.valor)}/mês</b></div>`).join('')}</details>
  </div>`;
}

/* ---------- Planos: ligar o "guardado" a uma caixinha, investimento ou conta ---------- */
function fontesBanco() {
  const cb = cacheBancos; if (!cb) return [];
  const out = [];
  cb.contas.filter(c => c.tipo === 'BANK').forEach(c => {
    (c.reservas || []).forEach(r => out.push({ chave: `res:${c.id}:${r.id}`, nome: `🐷 ${r.nome}`, sub: nomeContaPl(c), valor: r.valor }));
    out.push({ chave: `conta:${c.id}`, nome: `🏦 ${nomeContaPl(c)}`, sub: TIPO_CONTA_PLUGGY[c.subtipo] || 'Conta', valor: c.saldo || 0 });
  });
  (cb.investimentos || []).forEach(v => out.push({ chave: `inv:${v.id}`, nome: `📈 ${v.nome}`, sub: v.subtipo || v.tipo || 'Investimento', valor: v.saldo || 0 }));
  return out;
}
const fonteDoPlano = p => p.fonteBanco ? fontesBanco().find(f => f.chave === p.fonteBanco.chave) || null : null;
function blocoBancoPlano(p) {
  if (!pluggyPronta() || !pluggyConfigurada()) return '';
  pedirBancosSeVelho();
  if (!p.fonteBanco) return fontesBanco().length ? `<p class="small" style="margin:-4px 0 12px"><button class="link" data-a="pluggyLigar" data-v="${p.id}">🔗 Ligar a uma caixinha ou investimento do banco</button></p>` : '';
  const f = fonteDoPlano(p), dif = f ? Math.round((f.valor - guardado(p)) * 100) / 100 : 0;
  return `<div class="pl-fonte">
    <span>🔗 ${esc(p.fonteBanco.nome)}${f ? `: <b>${din(f.valor)}</b> no banco` : ' <small class="muted">(não encontrada agora)</small>'}</span>
    <span class="acoes">${f && Math.abs(dif) >= 0.01 ? `<button class="btn mini pri" data-a="pluggyAjustar" data-v="${p.id}">Ajustar guardado (${dif > 0 ? '+' : '−'}${din(Math.abs(dif))})</button>` : f ? '<small class="muted">✓ bate com o guardado</small>' : ''}
      <button class="link" data-a="pluggyDesligar" data-v="${p.id}">desligar</button></span>
  </div>`;
}
function modalLigarPlano(id) {
  const p = plano(id), fs = fontesBanco(); if (!p) return;
  abrirModal(`<h2>🔗 Ligar "${esc(p.nome)}" ao banco</h2>
    <p class="muted" style="margin-top:-6px">O plano mostra quanto tem lá e oferece ajustar o "guardado" quando mudar.</p>
    <form class="form" data-f="modal"><div class="full escolhas pluggy-contas">
      ${fs.map((f, k) => `<label class="escolha"><input type="radio" name="fonte" value="${esc(f.chave)}" ${k ? '' : 'checked'}><span><b>${esc(f.nome)} · ${din(f.valor)}</b><small>${esc(f.sub)}</small></span></label>`).join('')}
    </div><div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Ligar</button></div></form>`, d => {
    const f = fs.find(x => x.chave === d.fonte); if (!f) return false;
    p.fonteBanco = { chave: f.chave, nome: f.nome };
  });
}

const acoesPluggy = {
  pluggyBuscar: () => { modalPluggy(); },
  pluggyTodas: async () => {
    if (!podeTrocarTriagem()) return;
    await modalPluggyDireto();
  },
  pluggyAtualizar: () => { carregarBancos(true).catch(() => {}); },
  pluggyAgendarFatura: v => agendarFatura(v),
  pluggyLigar: v => modalLigarPlano(v),
  pluggyDesligar: v => { const p = plano(v); if (p && confirm('Desligar este plano do banco? O guardado continua como está.')) delete p.fonteBanco; },
  pluggyAjustar: v => {
    const p = plano(v), f = p && fonteDoPlano(p); if (!f) return;
    const dif = Math.round((f.valor - guardado(p)) * 100) / 100; if (Math.abs(dif) < 0.01) return;
    p.aportes.push({ id: uid(), valor: dif, data: hoje(), obs: `Ajuste pelo banco (${f.nome.replace(/^\S+\s/, '')})` });
    reagir(dif > 0 ? 'feliz' : 'triste', dif > 0 ? 'Cofrinho atualizado! 🐷' : 'Saiu um pouco do cofrinho… 😢');
  },
};
// "Buscar" da faixa de novidades: abre a janela e já busca todas.
async function modalPluggyDireto() {
  abrirModal(`<h2>🏦 Buscar do banco</h2><p class="muted">Procurando suas contas na Pluggy…</p>
    <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Cancelar</button></div>`);
  try { await carregarBancos(true); if (cacheBancos.erro) throw new Error(cacheBancos.erro); } catch (e) {
    if (modal.open) abrirModal(`<h2>🏦 Buscar do banco</h2><p class="ia-status erro">${esc(msgErroPonte(e))}</p><div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Fechar</button></div>`);
    return;
  }
  pluggyEstado.contas = cacheBancos.contas; pluggyEstado.itens = cacheBancos.itens;
  if (!modal.open) return;
  formPluggy();
  if (cacheBancos.contas.length > 1) buscarTodas();
}
