/* ---------- 🏦 Buscar do banco (Pluggy / Open Finance) ----------
   A ponte do Apps Script (acao "pluggy") lê na Pluggy as contas do conector MeuPluggy e as transações de uma
   conta num período. Aqui elas viram itens de extrato e entram na mesma triagem do OFX/CSV: nada é lançado
   sem "Confirmar". origem = "pluggy:<id da transação>" (buscar de novo não duplica).
   Por conta, o aparelho lembra banco, titular e até que dia já buscou (localStorage "apg-pluggy"). */

const pluggyPronta = () => App.modo === 'nuvem' && !!cfgCidades().url;
const pluggyEstado = { contas: null, itens: [], erro: '', carregando: false };

function lerMemPluggy() { try { return JSON.parse(localStorage.getItem('apg-pluggy')) || {}; } catch (e) { return {}; } }
function gravarMemPluggy(m) { try { localStorage.setItem('apg-pluggy', JSON.stringify(m)); } catch (e) { /* sem armazenamento */ } }

function botaoPluggy(cls = 'btn') {
  return pluggyPronta() ? `<button class="${cls}" data-a="pluggyBuscar">🏦 Buscar do banco</button>` : '';
}

const TIPO_CONTA_PLUGGY = { CHECKING_ACCOUNT: 'Conta corrente', SAVINGS_ACCOUNT: 'Poupança', CREDIT_CARD: 'Cartão de crédito' };
function rotuloConta(c) {
  const tipo = TIPO_CONTA_PLUGGY[c.subtipo] || (c.tipo === 'CREDIT' ? 'Cartão de crédito' : 'Conta');
  return `${c.apelido || c.nome || tipo}${c.numero ? ' · ' + c.numero : ''}`;
}
// Banco a partir do nome da conta (ex.: "Conta Inter" → Inter).
function bancoDaConta(c) {
  const txt = semAcentoApp(`${c.nome} ${c.apelido}`);
  return Extrato.BANCOS.find(b => txt.includes(semAcentoApp(b))) || '';
}
const fmtQuando = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

async function modalPluggy() {
  if (!pluggyPronta()) return alert('A busca no banco precisa do login e da ponte do Google (Apps Script) configurada.');
  if (ui.triagem && ui.triagem.itens.some(i => i.estado === 'pendente') &&
      !confirm(`Você tem uma triagem em andamento (${ui.triagem.arquivo}).\n\nBuscar do banco descarta os pendentes dela. Os já confirmados continuam salvos.\n\nContinuar?`)) return;
  abrirModal(`<h2>🏦 Buscar do banco</h2><p class="muted">Procurando suas contas na Pluggy…</p>
    <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Cancelar</button></div>`);
  try {
    const j = await chamarPonte({ acao: 'pluggy', tipo: 'contas' }, 60000);
    pluggyEstado.contas = j.contas || []; pluggyEstado.itens = j.itens || [];
  } catch (e) {
    if (!modal.open) return;
    const msg = /fetch|network|load failed|abort/i.test(e.message) ? 'Sem conexão com a ponte do Google. Tente de novo.' : e.message;
    abrirModal(`<h2>🏦 Buscar do banco</h2><p class="ia-status erro">${esc(msg)}</p>
      <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Fechar</button></div>`);
    return;
  }
  if (modal.open) formPluggy();
}

function formPluggy() {
  const contas = pluggyEstado.contas || [], mem = lerMemPluggy(), m = mem.contas || {};
  const avisosItens = pluggyEstado.itens.map(it => {
    const ok = it.status === 'UPDATED' && !it.erro;
    return `<p class="${ok ? 'muted small' : 'tri-aviso'}" style="margin:0">${ok ? '✓' : '⚠️'} ${esc(it.conector || 'Conexão')}${it.atualizado ? ' · atualizado em ' + fmtQuando(it.atualizado) : ''}${ok ? '' : ` · ${esc(it.erro || it.status)}. Se precisar, reconecte o banco no Meu Pluggy (meu.pluggy.ai).`}</p>`;
  }).join('');
  if (!contas.length) {
    abrirModal(`<h2>🏦 Buscar do banco</h2>${avisosItens}
      <p class="muted">Nenhuma conta encontrada. Confira se os bancos estão conectados no Meu Pluggy e se o Item ID está certo no Apps Script.</p>
      <div class="modal-acoes"><button type="button" class="btn" data-a="fecharModal">Fechar</button></div>`);
    return;
  }
  const ultima = contas.find(c => c.id === mem.ultima) || contas[0];
  abrirModal(`
    <h2>🏦 Buscar do banco</h2>
    <form class="form" data-f="modal" id="pluggy-form">
      <div class="full pluggy-itens">${avisosItens}</div>
      <div class="full"><span class="rotulo">Qual conta</span><div class="escolhas pluggy-contas">
        ${contas.map(c => `<label class="escolha"><input type="radio" name="conta" value="${esc(c.id)}" ${c === ultima ? 'checked' : ''}>
          <span><b>${c.tipo === 'CREDIT' ? '💳' : '🏦'} ${esc(rotuloConta(c))}</b><small>${esc(TIPO_CONTA_PLUGGY[c.subtipo] || c.tipo)}${c.dono ? ' · ' + esc(c.dono) : ''}${typeof c.saldo === 'number' ? ' · ' + (c.tipo === 'CREDIT' ? 'fatura ' : 'saldo ') + din(c.saldo) : ''}${m[c.id]?.ate ? ' · buscado até ' + fmtData(m[c.id].ate) : ''}</small></span></label>`).join('')}
      </div></div>
      <label>Banco<input name="banco" list="bancos-pl" required autocomplete="off" placeholder="Ex.: Inter, Bradesco"></label>
      <datalist id="bancos-pl">${Extrato.BANCOS.map(b => `<option value="${b}">`).join('')}</datalist>
      <label>De quem é a conta<input name="titular" list="titulares-pl" required autocomplete="off" placeholder="Ex.: Gustavo, Conjunta"></label>
      <datalist id="titulares-pl">${titulares().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Desde<input name="de" type="date" required></label>
      <label>Até<input name="ate" type="date" required value="${hoje()}"></label>
      <p class="muted small full" style="margin:0">As transações vão para a triagem: você confere e confirma cada uma. O que já foi lançado (pelo extrato ou numa busca anterior) aparece marcado.</p>
      <p class="ia-status full" hidden></p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Buscar</button></div>
    </form>`, d => { buscarPluggy(d); return false; });
  const f = $('#pluggy-form');
  // Ao escolher a conta, preenche banco/titular/período pelo que foi usado da última vez.
  const preencher = () => {
    const c = contas.find(x => x.id === f.querySelector('input[name=conta]:checked')?.value); if (!c) return;
    const lembrado = m[c.id] || {};
    f.banco.value = lembrado.banco || bancoDaConta(c);
    f.titular.value = lembrado.titular || (c.dono ? c.dono.split(' ')[0].charAt(0).toUpperCase() + c.dono.split(' ')[0].slice(1).toLowerCase() : '') || App.usuario?.nome?.split(' ')[0] || '';
    // Continua de onde parou (com 5 dias de folga para pegar o que entrou atrasado); a 1ª vez, os últimos 30 dias.
    f.de.value = lembrado.ate ? somaDias(lembrado.ate, -5) : somaDias(hoje(), -30);
  };
  f.addEventListener('change', e => { if (e.target.name === 'conta') preencher(); });
  preencher();
}

async function buscarPluggy(d) {
  const f = $('#pluggy-form'), st = f?.querySelector('.ia-status'), bt = f?.querySelector('button.pri');
  const status = (msg, erro) => { if (!st) return; st.hidden = !msg; st.textContent = msg; st.classList.toggle('erro', !!erro); };
  const conta = (pluggyEstado.contas || []).find(c => c.id === d.conta);
  if (!conta) return;
  if (d.de > d.ate) return status('"Desde" precisa ser antes de "Até".', true);
  if (bt) { bt.disabled = true; bt.textContent = 'Buscando…'; }
  status('Buscando as transações…');
  try {
    const j = await chamarPonte({ acao: 'pluggy', tipo: 'transacoes', conta: conta.id, de: d.de, ate: d.ate }, 90000);
    const opc = { banco: d.banco.trim(), meio: conta.tipo === 'CREDIT' ? 'credito' : 'debito', titular: d.titular.trim() };
    const todas = j.transacoes || [], efetivadas = todas.filter(t => t.status !== 'PENDING');
    if (!efetivadas.length) return status(todas.length ? `Só há ${todas.length} transação(ões) pendente(s) nesse período: elas entram quando o banco efetivar.` : 'Nenhuma transação nesse período.', true);
    const lidos = efetivadas.map((t, i) => itemDaPluggy(t, i, conta));
    const itens = Extrato.preparar(lidos, { ...opc, lancamentos: db.lancamentos, meuNome: App.usuario?.nome, categorias: listaCategorias().map(c => c.nome) });
    // Parcela do cartão na descrição ("Loja (2/10)").
    const parc = new Map(lidos.filter(x => x.parcelaTxt).map(x => [x.origem, x.parcelaTxt]));
    itens.forEach(i => { if (parc.has(i.origem) && i.estado !== 'duplicado' && !i.desc.includes(parc.get(i.origem))) i.desc += ` (${parc.get(i.origem)})`; });
    const agora = new Date();
    const meta = { agencia: '', conta: conta.numero || '', geradoEm: hoje(), geradoHora: agora.toTimeString().slice(0, 5),
      saldoFinal: conta.tipo === 'BANK' && typeof conta.saldo === 'number' ? conta.saldo : null, saldoData: conta.tipo === 'BANK' ? hoje() : '' };
    const mem = lerMemPluggy();
    mem.ultima = conta.id;
    mem.contas = { ...(mem.contas || {}), [conta.id]: { banco: opc.banco, titular: opc.titular, ate: [d.ate, (mem.contas || {})[conta.id]?.ate || ''].sort().pop() } };
    gravarMemPluggy(mem);
    fecharModal();
    ui.triagem = { arquivo: `Pluggy · ${rotuloConta(conta)} (${fmtData(d.de)} a ${fmtData(d.ate)})`, ...opc, itens, lote: uid(), em: hoje(), meta };
    ui.naTriagem = true; ui.aba = 'extratos'; ui.plano = null;
    const pend = todas.length - efetivadas.length;
    if (pend) setTimeout(() => alert(`${pend} transação(ões) ainda pendente(s) no banco ficaram de fora: busque de novo depois que forem efetivadas.`), 50);
    salvar(); render();
  } catch (e) {
    status(/fetch|network|load failed|abort/i.test(e.message) ? 'Sem conexão com a ponte do Google. Tente de novo.' : e.message, true);
  } finally {
    if (bt && bt.isConnected) { bt.disabled = false; bt.textContent = 'Buscar'; }
  }
}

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
    parcelaTxt: t.parcelas > 1 && t.parcela ? `${t.parcela}/${t.parcelas}` : '',
  };
}

const acoesPluggy = {
  pluggyBuscar: () => { modalPluggy(); },
};
