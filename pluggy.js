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
function gravarCacheBancos(c) { if (App.saindo) return; cacheBancos = c; try { localStorage.setItem('apg-pluggy-cache', JSON.stringify(c)); } catch (e) { /* sem armazenamento */ } }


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
const FOLGA_CARTAO = 60;
function sugestaoConta(c, contas) {
  const lembrado = (lerMemPluggy().contas || {})[c.id] || {};
  const primeiro = (c.dono || '').split(' ')[0];
  return {
    banco: lembrado.banco || bancoDaConta(c, contas),
    titular: lembrado.titular || (primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : '') || App.usuario?.nome?.split(' ')[0] || '',
    // Continua de onde parou (com 5 dias de folga para o que entrou atrasado); a 1ª vez, os últimos 30 dias.
    // Cartão: as compras chegam ao Open Finance com atraso (às vezes só quando a fatura fecha), mas com a data da compra —
    // por isso olha sempre os últimos 60 dias (a mesma origem nunca entra duas vezes).
    de: c.tipo === 'CREDIT' ? [somaDias(hoje(), -FOLGA_CARTAO), lembrado.ate ? somaDias(lembrado.ate, -5) : somaDias(hoje(), -30)].sort()[0]
      : lembrado.ate ? somaDias(lembrado.ate, -5) : somaDias(hoje(), -30),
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

/* ---------- importação automática (1x por dia, sem triagem) ----------
   Ao abrir o app (Início/Finanças), uma vez por dia por aparelho: busca as transações de todas as contas desde onde parou
   (5 dias de folga) e lança direto — com descrição/categoria pelo histórico, pelo modelo 🧠 e pela categoria do banco.
   Não duplica: mesmo id da Pluggy (origem) fica de fora; lançamento feito à mão com mesmo valor/tipo (±1 dia) só ganha a
   origem do banco; o que já veio por arquivo (OFX/CSV) com mesmo valor/tipo (±1 dia) é pulado. Tudo editável depois e
   "Cancelar importação" (Extratos) desfaz o lote. "apg-pluggy-auto" = { dia, n, ligados, em, erro, desligado }. */
function lerAuto() { try { return JSON.parse(localStorage.getItem('apg-pluggy-auto')) || {}; } catch (e) { return {}; } }
function gravarAuto(r) { if (App.saindo) return; try { localStorage.setItem('apg-pluggy-auto', JSON.stringify(r)); } catch (e) { /* sem armazenamento */ } }
let importando = false;
function agendarImportacao() {
  if (!pluggyPronta() || App.modo !== 'nuvem' || importando) return;
  const r = lerAuto();
  if (r.desligado || r.dia === hoje()) return;
  setTimeout(() => importarDoBanco(false), 0);
}
// opts (recomeço): { de: 'AAAA-MM-DD' (busca todas as contas desde esse dia), antigos: lançamentos apagados (para
// reaproveitar descrição/categoria do mesmo movimento), sugerir: memória do histórico feita ANTES de apagar }.
async function importarDoBanco(manual, opts = {}) {
  if (!pluggyPronta() || importando) return null;
  const antes = lerAuto();
  if (!manual && (antes.desligado || antes.dia === hoje())) return null;
  importando = true;
  gravarAuto({ ...antes, dia: hoje() });   // marca já: se falhar, tenta de novo amanhã (ou no botão)
  if (manual && ['inicio', 'financas', 'extratos', 'dados'].includes(ui.aba)) renderSeguro();
  let n = 0, ligados = 0, pulados = 0, reaproveitados = 0, pendentes = 0; const erros = [], usadosAntigos = new Set(), listaPend = [];
  try {
    await carregarBancos(true);
    if (cacheBancos.erro) throw new Error(cacheBancos.erro);
    const contas = cacheBancos.contas, lote = uid(), arquivo = opts.de ? `Banco (recomeço desde ${fmtData(opts.de)})` : `Banco (automático) · ${fmtData(hoje())}`;
    const sugerir = opts.sugerir || memoriaHistorico(), usados = new Set(), antigos = opts.antigos || [];
    const bancosCartao = contas.filter(c => c.tipo === 'CREDIT').map(c => sugestaoConta(c, contas).banco || nomeContaPl(c));
    for (const c of contas) {
      const s = sugestaoConta(c, contas);
      const opc = { banco: s.banco || nomeContaPl(c), meio: c.tipo === 'CREDIT' ? 'credito' : 'debito', titular: s.titular };
      const nAntes = n, ligAntes = ligados;
      try {
        const r = await transacoesDaConta(c, opc, opts.de || s.de, hoje());
        pendentes += r.pendentes || 0;
        (r.listaPend || []).forEach(x => listaPend.push({ ...x, conta: rotuloContaCon({ ...opc, titular: opc.titular || '' }) }));
        const t = { ...opc, lote, arquivo, em: hoje(), meta: r.meta };
        const pixCred = r.itens.filter(i => i.estado === 'pendente' && i.pixCredBanco), pixUsados = new Set();
        // Um movimento com problema não pode travar a conta inteira (nem as próximas importações): pula e avisa.
        r.itens.filter(i => i.estado === 'pendente').forEach(i => { try {
          // Mesmo movimento: tipo, valor e ±1 dia — e, quando o lançamento diz de que banco/meio é, o mesmo banco e meio
          // (um gasto de outra conta com o mesmo valor não pode "engolir" o movimento do banco).
          const bA = semAcentoApp(opc.banco || ''), mesmoBanco = l => { const b = semAcentoApp(l.banco); return !b || !bA || b.startsWith(bA) || bA.startsWith(b); };   // "Inter Debito" = "Inter"
          const mesmaConta = l => mesmoBanco(l) && (!l.meio || l.meio === opc.meio) && (!l.titular || !opc.titular || nomeIgual(l.titular, opc.titular)) && (!l.contaPluggy || l.contaPluggy === c.id);
          const igual = l => !usados.has(l.id) && l.tipo === i.tipo && Math.abs(l.valor - i.valor) < 0.005 && Math.abs(diasEntre(l.data, i.data)) <= 1 && mesmaConta(l);
          const aMao = db.lancamentos.find(l => !l.origem && igual(l));
          if (aMao) { usados.add(aMao.id); Object.assign(aMao, { origem: i.origem, contaPluggy: aMao.contaPluggy || c.id, banco: aMao.banco || opc.banco, meio: aMao.meio || opc.meio, titular: aMao.titular || opc.titular, bruto: aMao.bruto || i.bruto }); ligados++; return; }
          const deArquivo = db.lancamentos.find(l => l.origem && !l.origem.startsWith('pluggy:') && igual(l));
          if (deArquivo) { usados.add(deArquivo.id); pulados++; return; }
          // Recomeço: o mesmo movimento que já existia (mesmo id do banco ou mesmo valor/tipo ±2 dias) volta com a sua descrição/categoria.
          const velho = antigos.find(l => !usadosAntigos.has(l.id) && l.origem === i.origem) ||
            // Sem o mesmo id: só um antigo que NÃO veio da Pluggy (esse teria o próprio id), da mesma conta, mesmo valor/tipo ±2 dias.
            antigos.find(l => !usadosAntigos.has(l.id) && !String(l.origem || '').startsWith('pluggy:') &&
              l.tipo === i.tipo && Math.abs(l.valor - i.valor) < 0.005 && Math.abs(diasEntre(l.data, i.data)) <= 2 && mesmaConta(l));
          if (velho) {
            usadosAntigos.add(velho.id);
            Object.assign(i, { desc: velho.desc, categoria: velho.categoria, fixo: !!velho.fixo, titular: opc.titular });
            if (velho.subcategoria) i.subcategoria = velho.subcategoria;
            confirmarItem(i, t); n++; reaproveitados++;
            return;
          }
          // Pelo histórico (texto que identifica a outra parte) ou pelo modelo. Transferência nunca vem do modelo: só das regras abaixo.
          let sug = sugerir(i);
          if (!sug) { const m = ML.sugerir({ ...i, ...opc }); sug = m && m.categoria !== TRANSF ? m : {}; }
          if (sug.categoria && !i.entreCasa) i.categoria = sug.categoria;
          if (sug.subcategoria && !i.entreCasa) i.subcategoria = sug.subcategoria;
          if (sug.desc) i.desc = sug.desc + (i.parcela && !String(sug.desc).includes(`(${i.parcela}/`) ? ` (${i.parcela}/${i.parcelas})` : '');
          i.titular = opc.titular;
          // Pix entre vocês dois (ou entre as suas contas): sempre transferência entre contas.
          if (i.entreCasa) { i.categoria = TRANSF; porSubTransf(i, 'casa'); }
          // Pagamento de fatura de um cartão cujas compras entram no app (conectado ou já lançado): as compras já entram uma a uma,
          // então o pagamento (saída na conta e "pagamento recebido" no cartão) vira transferência e não conta duas vezes no saldo.
          // Cartão que NÃO está no app: o pagamento continua sendo a despesa.
          const x = { ...i, meio: opc.meio, banco: opc.banco };
          // Só a regra estrita do pagamento da fatura (o nome de uma loja ou de quem mandou um Pix com "fatura" não basta).
          if (ehFaturaLanc(x) && (opc.meio === 'credito' || cartaoNoApp(bancoDaFatura(x), bancosCartao))) { i.categoria = TRANSF; porSubTransf(i, 'fatura'); }
          // Pix no Crédito: o "crédito liberado" e o Pix que sai da conta se anulam (o gasto é a compra no cartão).
          // Cada "crédito liberado" anula um Pix só (o primeiro do mesmo dia e valor).
          const parDoCred = i.tipo === 'despesa' && opc.meio !== 'credito' && /^pix|pix enviado/.test(textoLanc(i)) &&
            pixCred.find(pc => !pixUsados.has(pc) && pc.data === i.data && Math.abs(pc.valor - i.valor) < 0.005);
          if (parDoCred) pixUsados.add(parDoCred);
          if (i.pixCredBanco || parDoCred) { i.categoria = TRANSF; porSubTransf(i, 'pixcred'); }
          confirmarItem(i, t); n++;
        } catch (e) { console.error(e); erros.push(`${nomeContaPl(c)}: um movimento de ${fmtData(i.data)} (${brl(i.valor)}) não pôde ser lido — lance à mão se precisar`); } });
        if (r.ruins) erros.push(`${nomeContaPl(c)}: ${r.ruins} movimento(s) do banco em formato inesperado ficaram de fora`);
        lembrarConta(c, opc, hoje());
        // Salva conta por conta: se o outro aparelho mandar novidades no meio (a próxima conta pode demorar), nada se perde.
        if (n > nAntes || ligados > ligAntes) salvar();
        // Pix da conta que entrou numa importação anterior e só agora ganhou o "crédito liberado".
        pixCred.filter(pc => !pixUsados.has(pc)).forEach(pc => { const par = pixDaContaDoCredito({ ...pc, banco: opc.banco, contaPluggy: c.id }, db.lancamentos); if (par) { par.categoria = TRANSF; porSubTransf(par, 'pixcred'); } });
      } catch (e) { erros.push(`${nomeContaPl(c)}: ${msgErroPonte(e)}`); }
    }
  } catch (e) { erros.push(msgErroPonte(e)); }
  gravarAuto({ ...lerAuto(), dia: hoje(), n, ligados, pulados, pendentes, listaPend: listaPend.sort((a, b) => b.data.localeCompare(a.data)).slice(0, 50), em: Date.now(), erro: erros.join(' · ') });
  importando = false;
  if (n || ligados) { salvar(); reagir('feliz', n ? `${n} lançamento${n > 1 ? 's' : ''} do banco! 🏦` : 'Conferi com o banco ✓'); }
  if (manual) alert(erros.length && !n ? 'Não consegui importar: ' + erros.join(' · ')
    : `${n ? `${n} lançamento${n > 1 ? 's' : ''} novo${n > 1 ? 's' : ''} do banco.` : 'Nada novo no banco.'}${reaproveitados ? ` ${reaproveitados} com a descrição e a categoria que você já tinha dado.` : ''}${pendentes ? `\n\n${pendentes} transaç${pendentes === 1 ? 'ão ainda pendente' : 'ões ainda pendentes'} no banco: entram quando forem efetivadas (veja em Finanças → Bancos e cartões → Pendentes no banco).` : ''}${!n && bancoAtualizadoEm() ? `\n\nO banco foi atualizado pela Pluggy em ${bancoAtualizadoEm()}. Movimentações mais novas que isso ainda não chegaram (o Meu Pluggy atualiza 1x por dia); para adiantar, atualize a conexão no meu.pluggy.ai e toque de novo em "Atualizar do banco".` : ''}${ligados ? ` ${ligados} que você já tinha lançado foram ligados ao banco.` : ''}${pulados ? ` ${pulados} já estava${pulados > 1 ? 'm' : ''} lançado${pulados > 1 ? 's' : ''} por extrato (mesmo banco, valor e dia) e não entr${pulados > 1 ? 'aram' : 'ou'} de novo.` : ''}${erros.length ? '\n\nAlgumas contas falharam: ' + erros.join(' · ') : ''}`);
  if (['inicio', 'financas', 'extratos', 'dados'].includes(ui.aba)) renderSeguro();
  return { erros, usadosAntigos };
}
const botaoPluggy = (cls = 'btn') => pluggyPronta() ? `<button class="${cls}" data-a="pluggyImportar" ${importando ? 'disabled' : ''}>${importando ? '⏳ Importando…' : '🔄 Atualizar do banco'}</button>` : '';
// Quando a Pluggy atualizou as conexões pela última vez (a mais antiga, que é a que limita o que chega).
function bancoAtualizadoEm() {
  const ds = (cacheBancos?.itens || []).map(i => i.atualizado).filter(Boolean).sort();
  return ds.length ? fmtQuando(ds[0]) : '';
}
// Linha de status (Bancos e cartões / Configurações).
function statusImportacao() {
  const r = lerAuto();
  if (importando) return '⏳ Importando do banco…';
  if (r.desligado) return 'Importação automática desligada.';
  if (!r.em) return 'Importa sozinho uma vez por dia, quando você abre o app.';
  const quando = fmtQuando(new Date(r.em).toISOString());
  return `Última importação: ${quando} · ${r.n ? `${r.n} novo${r.n > 1 ? 's' : ''}` : 'nada novo'}${r.pendentes ? ` · ${r.pendentes} pendente${r.pendentes > 1 ? 's' : ''} no banco` : ''}${bancoAtualizadoEm() ? ` · banco atualizado pela Pluggy em ${bancoAtualizadoEm()}` : ''}${r.erro ? ' · ⚠️ ' + r.erro : ''}`;
}

/* ---------- 🧹 Apagar e recomeçar pelo banco ----------
   Baixa um backup, apaga os lançamentos (só os dos bancos conectados, ou todos) e busca tudo de novo desde uma data.
   O que já existia é reaproveitado: o mesmo movimento volta com a descrição/categoria que você tinha dado, e o
   histórico (memória feita antes de apagar) sugere o resto. Lançamentos de outros bancos e feitos à mão podem ficar. */
// As contas conectadas, cada uma como o app identifica uma conta: banco + meio + titular (e o id da Pluggy).
function contasConectadas() {
  const contas = cacheBancos?.contas || [];
  return contas.map(c => { const s = sugestaoConta(c, contas); return { id: c.id, banco: s.banco || nomeContaPl(c), meio: c.tipo === 'CREDIT' ? 'credito' : 'debito', titular: s.titular || '' }; });
}
const nomeIgual = (a, b) => { a = semAcentoApp(a || '').trim(); b = semAcentoApp(b || '').trim(); return !!a && !!b && (a.startsWith(b) || b.startsWith(a)); };   // "Inter Debito" = "Inter"
// Lançamento de uma conta conectada: pelo id da conta na Pluggy, ou mesmo banco, meio E titular.
// Conta do mesmo banco que não está na Pluggy (ex.: a do outro, importada por arquivo) fica de fora.
const daContaConectada = (l, contas) => contas.some(c => (l.contaPluggy && l.contaPluggy === c.id) ||
  (!l.contaPluggy && nomeIgual(l.banco, c.banco) && l.meio === c.meio && nomeIgual(l.titular, c.titular)));
const rotuloContaCon = c => `${c.banco} (${c.meio === 'credito' ? 'cartão' : 'conta'}${c.titular ? ', ' + c.titular : ''})`;
function modalRecomecar() {
  const contas = contasConectadas(), total = db.lancamentos.length, nBanco = db.lancamentos.filter(l => daContaConectada(l, contas)).length;
  abrirModal(`<h2>🧹 Apagar e recomeçar pelo banco</h2>
    <p class="muted" style="margin-top:-6px">Apaga os lançamentos e busca tudo de novo pela integração. Descrições e categorias que você já arrumou voltam nos mesmos movimentos.</p>
    <form class="form" data-f="modal" id="recomecar-form">
      <div class="full escolhas pluggy-contas">
        <label class="escolha"><input type="radio" name="quais" value="banco" checked><span><b>Só os das contas conectadas (${nBanco})</b>
          <small>${esc(contas.map(rotuloContaCon).join(', ') || 'nenhuma')}. Continuam os lançados à mão e os de outras contas (${total - nBanco}), mesmo que sejam do mesmo banco.</small></span></label>
        <label class="escolha"><input type="radio" name="quais" value="todos"><span><b>Todos os lançamentos (${total})</b>
          <small>Inclusive os feitos à mão e os de bancos que não estão na Pluggy (esses não voltam).</small></span></label>
      </div>
      <label class="full">Buscar no banco desde<input type="date" name="de" required value="${somaDias(hoje(), -365)}" max="${hoje()}"></label>
      <p class="muted small full" style="margin:0">Pelo Open Finance os bancos costumam liberar até uns 12 meses de histórico (cartão às vezes menos).</p>
      <p class="tri-aviso full">💾 Antes de apagar, o app baixa um <b>backup</b> com tudo. Se algo der errado: Configurações → Restaurar backup.</p>
      <label class="full cal-check"><input type="checkbox" name="certeza" required><span>Entendi, pode apagar e buscar de novo</span></label>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn perigo">Apagar e recomeçar</button></div>
    </form>`, d => { recomecarPeloBanco(d.quais, d.de); });
}
async function recomecarPeloBanco(quais, de) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(de || '')) return;
  if (importando) return alert('Já há uma importação do banco em andamento. Espere terminar e tente de novo.');
  // Só apaga depois de confirmar que a ponte e o banco estão respondendo.
  try { await carregarBancos(true); } catch (e) { /* o erro fica em cacheBancos.erro */ }
  if (!cacheBancos || cacheBancos.erro || !(cacheBancos.contas || []).length) return alert('Não consegui falar com o banco agora' + (cacheBancos?.erro ? ` (${cacheBancos.erro})` : '') + '. Nada foi apagado.');
  baixar(`backup-meu-controle-antes-do-recomeco-${hoje()}.json`, JSON.stringify(db, null, 2), 'application/json');
  const contas = contasConectadas(), sugerir = memoriaHistorico();   // memória feita antes de apagar
  const antigos = db.lancamentos.filter(l => quais === 'todos' || daContaConectada(l, contas));
  const ids = new Set(antigos.map(l => l.id));
  db.lancamentos = db.lancamentos.filter(l => !ids.has(l.id));
  const mem = lerMemPluggy(); Object.values(mem.contas || {}).forEach(c => { c.ate = ''; }); gravarMemPluggy(mem);
  salvar(); render();
  const r = await importarDoBanco(true, { de, antigos, sugerir });
  // Deu erro no meio: devolve os antigos que não voltaram pelo banco (melhor sobrar do que perder; "Arrumar dados" acha duplicados).
  if (!r || r.erros.length) {
    const origens = new Set(db.lancamentos.map(l => l.origem).filter(Boolean));
    const volta = antigos.filter(l => !(r && r.usadosAntigos.has(l.id)) && !(l.origem && origens.has(l.origem)));
    if (volta.length) { db.lancamentos.push(...volta); salvar(); render(); alert(`A importação não terminou direito, então ${volta.length} lançamento${volta.length > 1 ? 's' : ''} antigo${volta.length > 1 ? 's' : ''} voltou${volta.length > 1 ? 'aram' : ''} para o app. Confira em "Arrumar dados" se ficou algo repetido.`); }
  }
}

/* ---------- Configurações: contas do banco (banco/titular de cada uma) ---------- */
function cartaoConfigBanco() {
  if (!pluggyPronta() || !pluggyConfigurada() || !cacheBancos?.contas?.length) return '';
  const contas = cacheBancos.contas, r = lerAuto();
  return `<div class="card"><h2>🏦 Banco (Pluggy)</h2>
    <p class="muted small" style="margin-top:-6px">${esc(statusImportacao())}</p>
    <label class="cal-check" style="margin:8px 0 12px"><input type="checkbox" data-c="pluggyAuto" ${r.desligado ? '' : 'checked'}><span>Importar sozinho todo dia (lança direto; você edita se precisar)</span></label>
    <div class="pl-config">${contas.map(c => { const s = sugestaoConta(c, contas); return `<div class="pl-config-linha">
      <span>${c.tipo === 'CREDIT' ? '💳' : '🏦'} <b>${esc(rotuloConta(c))}</b></span>
      <input data-c="pluggyConta" data-i="${esc(c.id)}" data-f="banco" value="${esc(s.banco)}" placeholder="Banco" aria-label="Banco de ${esc(nomeContaPl(c))}">
      <input data-c="pluggyConta" data-i="${esc(c.id)}" data-f="titular" value="${esc(s.titular)}" placeholder="De quem é" aria-label="Titular de ${esc(nomeContaPl(c))}"></div>`; }).join('')}</div>
    <div class="acoes" style="margin-top:12px">${botaoPluggy()}<a class="btn" href="https://meu.pluggy.ai/connections" target="_blank" rel="noopener" title="No Meu Pluggy dá para atualizar a conexão com o banco">↗ Abrir o Meu Pluggy</a><button class="btn perigo" data-a="pluggyRecomecar" ${importando ? 'disabled title="Espere a importação do banco terminar"' : ''}>🧹 Apagar e recomeçar pelo banco</button></div>
    <p class="muted small" style="margin:8px 0 0">O Meu Pluggy atualiza os bancos 1x por dia (a Pluggy não deixa o app pedir antes). Movimentações de hoje podem chegar só amanhã; para adiantar, atualize a conexão no Meu Pluggy e depois toque em "🔄 Atualizar do banco". Compras pendentes entram quando forem efetivadas.</p>
  </div>`;
}
// Alterações do cartão de configurações (chamado pelo "change" geral do app).
function mudouConfigBanco(el) {
  if (el.dataset.c === 'pluggyAuto') { gravarAuto({ ...lerAuto(), desligado: !el.checked }); return true; }
  if (el.dataset.c === 'pluggyConta') {
    const mem = lerMemPluggy(); mem.contas = mem.contas || {};
    mem.contas[el.dataset.i] = { ...(mem.contas[el.dataset.i] || {}), [el.dataset.f]: el.value.trim() };
    gravarMemPluggy(mem); return true;
  }
  return false;
}
async function transacoesDaConta(conta, opc, de, ate) {
  // A ponte busca em partes (limite de páginas por chamada): enquanto ela devolver "depois", pede o resto.
  // Se não terminar, dá erro — assim o "até onde já importei" da conta não avança por cima do que faltou.
  const todas = [];
  let depois = '';
  for (let parte = 0; ; parte++) {
    if (parte >= 20) throw new Error('muitas transações nesse período; tente de novo com um período menor');
    const j = await chamarPonte({ acao: 'pluggy', tipo: 'transacoes', conta: conta.id, de, ate, marcar: ate >= hoje(), depois }, 90000);
    todas.push(...(j.transacoes || []));
    depois = typeof j.depois === 'string' ? j.depois : '';
    if (!depois) break;
  }
  const efetivadas = todas.filter(t => t.status !== 'PENDING');
  let ruins = 0;
  const lidos = efetivadas.map((t, i) => { try { return itemDaPluggy(t, i, conta); } catch (e) { console.error(e); ruins++; return null; } }).filter(Boolean);
  const itens = lidos.length ? Extrato.preparar(lidos, { ...opc, lancamentos: db.lancamentos, meuNome: App.usuario?.nome, nomesCasa: nomesDaCasa(), categorias: listaCategorias().map(c => c.nome) }) : [];
  const porOrigem = new Map(lidos.map(x => [x.origem, x]));
  itens.forEach(i => {
    const x = porOrigem.get(i.origem) || {};
    // Parcela do cartão na descrição ("Loja (2/10)") e guardada para a tela de parcelas.
    if (x.parcela) { i.parcela = x.parcela; i.parcelas = x.parcelas; if (i.estado !== 'duplicado' && !i.desc.includes(`(${x.parcela}/${x.parcelas})`)) i.desc += ` (${x.parcela}/${x.parcelas})`; }
    if (x.catBanco) i.catBanco = x.catBanco;
    if (x.cnae) i.cnae = x.cnae;
    i.contaPluggy = conta.id;
    // "Crédito liberado - Pix no Crédito": só o texto do próprio banco, sem pagador de fora (o nome de quem manda um Pix não vale).
    i.pixCredBanco = i.tipo === 'receita' && !x.nome && /pix no credito|credito liberado/.test(semAcentoApp(x.bruto || ''));
    // Sem histórico nem regra (ficou "Outros"): usa a categoria que o banco/Pluggy deu, se existir no app.
    if (i.estado !== 'duplicado' && i.categoria === 'Outros') { const c = categoriaDoBanco(x, i.tipo); if (c) i.categoria = c; }
  });
  const agora = new Date();
  const meta = { agencia: '', conta: conta.numero || '', geradoEm: hoje(), geradoHora: agora.toTimeString().slice(0, 5),
    saldoFinal: conta.tipo === 'BANK' && typeof conta.saldo === 'number' ? conta.saldo : null, saldoData: conta.tipo === 'BANK' ? hoje() : '' };
  // Pendentes (ainda não efetivadas): não são lançadas, mas ficam numa lista para conferir no app do banco depois.
  const listaPend = todas.filter(t => t.status === 'PENDING').map((t, i) => { try {
    const x = itemDaPluggy(t, i, conta);
    return { data: x.data, hora: x.hora, tipo: x.tipo, valor: x.valor, desc: String(x.nome || x.memo || 'Sem descrição').slice(0, 80) };
  } catch (e) { return null; } }).filter(Boolean);
  return { itens, meta, pendentes: todas.length - efetivadas.length, ruins, listaPend };
}
function lembrarConta(conta, opc, ate) {
  const mem = lerMemPluggy();
  mem.ultima = conta.id;
  mem.contas = { ...(mem.contas || {}), [conta.id]: { banco: opc.banco, titular: opc.titular, ate: [ate, (mem.contas || {})[conta.id]?.ate || ''].sort().pop() } };
  gravarMemPluggy(mem);
  if (cacheBancos?.novas?.[conta.id]) { delete cacheBancos.novas[conta.id]; gravarCacheBancos(cacheBancos); }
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
      ${linhaConfereFatura(c)}
      ${f && f.total ? (faturaAgendada(c, f) ? '<small class="muted">📅 Fatura já está nos lançamentos futuros</small>'
        : `<button class="link" data-a="pluggyAgendarFatura" data-v="${esc(c.id)}">📅 Agendar o pagamento da fatura</button>`) : ''}
    </div>`;
  };
  return `<div class="card pl-bancos">
    <div class="topo secao"><h2>🏦 Bancos e cartões</h2><button class="link" data-a="pluggyAtualizar" title="Buscar os dados de novo">${pluggyEstado.carregando ? 'Atualizando…' : '🔄 ' + (cb.em ? fmtQuando(new Date(cb.em).toISOString()) : '')}</button></div>
    ${bancoAtualizadoEm() ? `<p class="muted small" style="margin:-4px 0 8px">Banco atualizado pela Pluggy em ${bancoAtualizadoEm()}</p>` : ''}
    ${cb.erro ? `<p class="tri-aviso" style="margin:0 0 10px">⚠️ ${esc(cb.erro)}</p>` : ''}
    ${novas ? `<div class="pl-novas-faixa"><span>🔔 <b>${novas} transaç${novas === 1 ? 'ão nova' : 'ões novas'}</b> no banco</span><button class="btn pri mini" data-a="pluggyImportar">Importar agora</button></div>` : ''}
    ${blocoPendentes()}
    ${bancos.map(linhaBanco).join('')}
    ${invest.length ? `<details class="pl-invest"><summary><span>📈 Investimentos<small>${invest.length} aplicaç${invest.length === 1 ? 'ão' : 'ões'}</small></span><b>${din(soma(invest, v => v.saldo))}</b></summary>
      ${invest.map(v => `<div class="pl-linha pl-sub"><span>${esc(v.nome)}<small>${esc(v.subtipo || v.tipo || '')}${v.vencimento ? ' · vence ' + fmtData(v.vencimento) : ''}</small></span><b>${din(v.saldo)}</b></div>`).join('')}</details>` : ''}
    ${bancos.length || invest.length ? `<div class="pl-linha total"><span>Total nos bancos</span><b>${din(totalBancos)}</b></div>` : ''}
    ${temAlelo() ? `<div class="pl-linha" data-a="verAlelo" role="button" tabindex="0" style="cursor:pointer"><span>💳 Alelo<small>vale · fora dos totais do mês</small></span><b>${din(saldoAlelo())}</b></div>` : ''}
    ${temDinheiro() ? `<div class="pl-linha" data-a="verDinheiro" role="button" tabindex="0" style="cursor:pointer"><span>💵 Dinheiro em casa<small>conta do app · fora do total dos bancos</small></span><b>${din(saldoDinheiro())}</b></div>` : ''}
    ${cartoes.map(linhaCartao).join('')}
  </div>`;
}

// Transações ainda pendentes no banco (da última importação): só para conferir, não entram no saldo.
function blocoPendentes() {
  const r = lerAuto(), lista = Array.isArray(r.listaPend) ? r.listaPend.filter(x => x && typeof x === 'object') : [];
  // Importação feita antes desta versão: sabe quantas são, mas não guardou a lista.
  if (!lista.length) return r.pendentes > 0 && !Array.isArray(r.listaPend) ? `<div class="pl-novas-faixa"><span>⏳ <b>${r.pendentes} pendente${r.pendentes > 1 ? 's' : ''}</b> no banco</span><button class="btn mini" data-a="pluggyImportar">Ver lista</button></div>` : '';
  const quando = r.em ? fmtQuando(new Date(r.em).toISOString()) : '';
  // Total do topo = só as saídas (gastos que ainda vão entrar); entradas (ex.: pagamento da fatura no cartão) aparecem à parte, sem misturar.
  const val = x => Number(x.valor) || 0, sai = soma(lista.filter(x => x.tipo !== 'receita'), val), ent = soma(lista.filter(x => x.tipo === 'receita'), val);
  return `<details class="pl-invest pl-pend"><summary><span>⏳ Pendentes no banco<small>${lista.length} transaç${lista.length === 1 ? 'ão' : 'ões'} · ainda não entram no saldo${ent ? ` · entradas +${din(ent)}` : ''}</small></span><b class="mov-val">${sai ? '−' + din(sai) : '+' + din(ent)}</b></summary>
    ${lista.map(x => `<div class="pl-linha pl-sub"><span>${esc(x.desc)}<small>${fmtData(x.data)}${typeof x.hora === 'string' && /^\d\d:\d\d$/.test(x.hora) ? ' ' + esc(x.hora) : ''} · ${esc(x.conta || '')}</small></span><b class="mov-val ${x.tipo === 'receita' ? 'pos' : ''}">${x.tipo === 'receita' ? '+' : '−'}${din(Number(x.valor) || 0)}</b></div>`).join('')}
    <p class="muted small" style="margin:6px 0 0">Da última importação${quando ? ' (' + quando + ')' : ''}. Quando o banco efetivar, entram sozinhas nos lançamentos.</p></details>`;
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
  pluggyImportar: () => { importarDoBanco(true); return Promise.resolve(); },
  pluggyRecomecar: () => modalRecomecar(),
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
