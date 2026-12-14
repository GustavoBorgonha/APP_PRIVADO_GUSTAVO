/* Qualidade de vida: conferência da fatura, assinaturas, ponte desatualizada, desfazer, subcategorias em sequência,
   regras fixas de categoria, limites por categoria, backup semanal no Drive, atalhos de teclado, arrastar no extrato
   e "o que mudou desde a última visita". Tudo sem IA e sem chamadas extras ao banco (usa o que o app já tem). */

const lerLS = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? padrao; } catch (e) { return padrao; } };
const gravarLS = (k, v) => { if (typeof App !== 'undefined' && App.saindo) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } };

/* ---------- 1. Conferir a fatura do cartão ----------
   A Pluggy diz o total de cada fatura e a data em que ela fechou. As compras daquela fatura são as do cartão entre o
   fechamento anterior (exclusive) e o fechamento dela; somando (menos estornos, sem o pagamento) dá para ver se falta algo. */
function conferenciasFatura(c) {
  const fs = (c.faturas || []).filter(f => DATA_OK.test(f.fechamento || '') && f.fechamento < hoje() && typeof f.total === 'number')
    .sort((a, b) => a.fechamento.localeCompare(b.fechamento));
  const res = [];
  for (let k = 1; k < fs.length; k++) {
    const de = fs[k - 1].fechamento, ate = fs[k].fechamento;
    const ls = db.lancamentos.filter(l => l.contaPluggy === c.id && l.data > de && l.data <= ate && !ehTransf(l));
    const noApp = Math.round(soma(ls, l => l.tipo === 'despesa' ? l.valor : -l.valor) * 100) / 100, banco = Math.round(Math.abs(fs[k].total) * 100) / 100;
    res.push({ id: fs[k].id || ate, de, ate, banco, noApp, dif: Math.round((banco - noApp) * 100) / 100, n: ls.length });
  }
  return res.reverse();   // a mais recente primeiro
}
const faturaOk = r => Math.abs(r.dif) < 1 || lerLS('apg-fatura-ok', []).includes(r.id);
function linhaConfereFatura(c) {
  const r = conferenciasFatura(c)[0]; if (!r) return '';
  const quando = `fatura que fechou em ${fmtData(r.ate)}`;
  if (faturaOk(r)) return `<small class="muted pl-confere ok">✓ A ${quando} confere com o app (${din(r.banco)})</small>`;
  return `<div class="pl-confere alerta"><small>⚠️ A ${quando} tem <b>${din(r.banco)}</b> no banco e <b>${din(r.noApp)}</b> no app
      (${r.dif > 0 ? 'faltam ' + din(r.dif) : 'sobram ' + din(-r.dif)}).</small>
    <span><button class="link" data-a="verCartaoApp" data-v="${esc(c.id)}">Ver compras</button> · <button class="link" data-a="faturaCerta" data-v="${esc(r.id)}">Está certo assim</button></span></div>`;
}
function faturasComDiferenca() {
  if (typeof cacheBancos === 'undefined' || !cacheBancos?.contas) return [];
  return cacheBancos.contas.filter(c => c.tipo === 'CREDIT').map(c => ({ c, r: conferenciasFatura(c)[0] })).filter(x => x.r && !faturaOk(x.r));
}

/* ---------- 2. Assinaturas (cobranças de todo mês) e aviso de aumento ---------- */
function assinaturas() {
  const desde = mesDesloc(mesAtual(), -6) + '-01', grupos = new Map();
  db.lancamentos.forEach(l => {
    if (l.tipo !== 'despesa' || ehTransf(l) || l.parcelas || !l.data || l.data < desde) return;
    const k = chaveMov(l.desc); if (!k || k.length < 3) return;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  });
  const lista = [];
  grupos.forEach((ls, k) => {
    ls.sort((a, b) => a.data.localeCompare(b.data));
    const porMes = new Map(); ls.forEach(l => porMes.set(l.data.slice(0, 7), (porMes.get(l.data.slice(0, 7)) || 0) + 1));
    const meses = porMes.size, umPorMes = [...porMes.values()].filter(n => n === 1).length;
    const ult = ls[ls.length - 1];
    if (meses < 3 || umPorMes < meses * 0.75 || diasEntre(ult.data, hoje()) > 45) return;
    const ant = ls.slice(0, -1).reverse().find(l => Math.abs(l.valor - ult.valor) >= 0.01);
    const subiu = ant && ls[ls.length - 2] === ant && ult.valor > ant.valor * 1.02 ? ant.valor : 0;
    const dias = {}; ls.forEach(l => { const d = +l.data.slice(8); dias[d] = (dias[d] || 0) + 1; });
    const dia = +Object.entries(dias).sort((a, b) => b[1] - a[1])[0][0];
    lista.push({ k, nome: ult.desc, valor: ult.valor, antes: subiu, data: ult.data, dia, categoria: ult.categoria, meses, id: ult.id });
  });
  return lista.sort((a, b) => b.valor - a.valor);
}
const aumentosAssin = () => { const vistos = lerLS('apg-assin-ok', []); return assinaturas().filter(a => a.antes && !vistos.includes(a.k + '|' + a.valor)); };
function modalAssinaturas() {
  const as = assinaturas(), total = soma(as, a => a.valor);
  abrirModal(`<h2>💳 Minhas assinaturas</h2>
    <p class="muted" style="margin-top:-6px">Cobranças que aparecem 1 vez por mês nos últimos meses (o app acha sozinho pelo extrato).</p>
    ${as.length ? `<div class="assin-lista">${as.map(a => `<div class="pl-linha"><span>${iconeCat(a.categoria, 'despesa')} ${esc(a.nome)}
        <small>todo dia ~${a.dia} · ${a.meses} meses${a.antes ? ` · <b class="neg">subiu de ${din(a.antes)}</b>` : ''}</small></span><b>${din(a.valor)}</b></div>`).join('')}
      <div class="pl-linha total"><span>Total por mês</span><b>${din(total)}</b></div><p class="muted small">Por ano: ${din(total * 12)}</p></div>`
      : `<div class="vazio">${panda('preguica')}Nenhuma cobrança mensal encontrada ainda (precisa de 3 meses).</div>`}
    <div class="modal-acoes"><button type="button" class="btn pri" data-a="fecharModal">Fechar</button></div>`);
}

/* ---------- 3. Ponte (Apps Script) desatualizada ---------- */
const PONTE_ESPERADA = 2;
function registrarVersaoPonte(j) {
  if (!j || typeof j !== 'object') return;
  const v = Number(j.versaoPonte) || 1;
  if (lerLS('apg-ponte-versao', 0) !== v) gravarLS('apg-ponte-versao', v);
}
const ponteDesatualizada = () => { const v = lerLS('apg-ponte-versao', 0); return v > 0 && v < PONTE_ESPERADA; };
function modalPonte() {
  abrirModal(`<h2>🔧 Atualizar a ponte do Google</h2>
    <p class="muted" style="margin-top:-6px">A ponte (Apps Script) é a parte que fala com a IA, os bancos e o Telegram. Ela tem uma versão nova; leva uns 2 minutos.</p>
    <ol class="passos">
      <li>Abra o código novo: no GitHub do app, arquivo <b>apps-script/Codigo.gs</b> → botão <b>Raw</b> → selecione tudo e copie.</li>
      <li>Abra o projeto da ponte em <b>script.google.com</b>. <b>Só na primeira vez:</b> copie antes as suas linhas de chave
        (TELEGRAM_TOKEN, GEMINI_KEY, PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITENS) para um bloco de notas.</li>
      <li>Apague tudo, cole o código novo e (só na primeira vez) cole as suas chaves de volta no lugar dos COLE_AQUI. Daqui para a frente
        elas ficam guardadas e não precisa mais.</li>
      <li>Salve (💾), escolha a função <b>autorizarDrive</b> e clique em <b>Executar</b> (o Google pede permissão para o backup no Drive).</li>
      <li><b>Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar.</b></li>
    </ol>
    <p class="muted small">Ponte atual: versão ${lerLS('apg-ponte-versao', 1)} · o app espera a ${PONTE_ESPERADA}.</p>
    <div class="modal-acoes"><button type="button" class="btn pri" data-a="fecharModal">Entendi</button></div>`);
}

/* ---------- 4. Desfazer ----------
   Antes de cada ação/janela, uma foto dos lançamentos e categorias; se a ação apagou algum ou mudou vários,
   aparece "Desfazer" por 10 segundos. */
let fotoAntes = null, timerDesfazer = 0;
function fotoDesfazer() {
  try { return { l: db.lancamentos.map(x => JSON.stringify(x)), c: JSON.stringify(db.categorias || []), a: JSON.stringify(db.agendados || []) }; } catch (e) { return null; }
}
function conferirDesfazer(antes) {
  if (!antes) return;
  const agora = new Map(db.lancamentos.map(x => [x.id, JSON.stringify(x)]));
  const antesIds = new Map(antes.l.map(s => [JSON.parse(s).id, s]));
  let apagados = 0, mudados = 0, novos = 0;
  antesIds.forEach((s, id) => { if (!agora.has(id)) apagados++; else if (agora.get(id) !== s) mudados++; });
  agora.forEach((_, id) => { if (!antesIds.has(id)) novos++; });
  const cats = JSON.stringify(db.categorias || []) !== antes.c;
  if (!apagados && mudados + novos < 2 && !(cats && (apagados || mudados))) return;
  const partes = [], pl = n => n > 1 ? 's' : '';
  if (apagados) partes.push(`${apagados} lançamento${pl(apagados)} apagado${pl(apagados)}`);
  if (mudados) partes.push(`${mudados} alterado${pl(mudados)}`);
  if (novos) partes.push(`${novos} novo${pl(novos)}`);
  fotoAntes = antes;
  mostrarDesfazer(apagados ? partes.join(', ') : `${partes.join(', ')} (lançamentos)`);
}
function mostrarDesfazer(txt) {
  let el = document.getElementById('desfazer');
  if (!el) { el = document.createElement('div'); el.id = 'desfazer'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(txt)}</span><button type="button" data-a="desfazer">Desfazer</button>`;
  el.classList.add('on');
  clearTimeout(timerDesfazer);
  timerDesfazer = setTimeout(() => { el.classList.remove('on'); fotoAntes = null; }, 10000);
}
function desfazer() {
  if (!fotoAntes) return;
  db.lancamentos = fotoAntes.l.map(s => JSON.parse(s));
  db.categorias = JSON.parse(fotoAntes.c);
  db.agendados = JSON.parse(fotoAntes.a);
  if (typeof versaoCats !== 'undefined') versaoCats++;
  fotoAntes = null;
  document.getElementById('desfazer')?.classList.remove('on');
  reagir('feliz', 'Desfeito! ↩️');
}
const ACOES_SEM_FOTO = new Set(['aba', 'mes', 'olho', 'filtro', 'conta', 'contaTudo', 'fecharModal', 'desfazer', 'tkDestaques', 'tkFechar', 'chatSugestao']);

/* ---------- 5. Subcategorias em sequência ---------- */
const pularSubs = new Set();
function preencherSubs(n = 0) {
  if (!n) pularSubs.clear();
  const fila = lancsSemSub().filter(l => !pularSubs.has(l.id)).sort((a, b) => b.data.localeCompare(a.data));
  if (!fila.length) { if (n) reagir('feliz', 'Tudo com subcategoria! 🎉'); else alert('Nenhum lançamento sem subcategoria. 🎉'); return; }
  const l = fila[0], sug = subPeloHistorico(l), total = fila.length;
  abrirModal(`<h2>🗂️ Escolher subcategoria <small class="muted">${n + 1} de ${n + total}</small></h2>
    <div class="pl-linha" style="margin:-4px 0 10px"><span>${esc(l.desc)}<small>${fmtData(l.data)} · ${esc(nomeConta(l))}${l.bruto && l.bruto !== l.desc ? ' · ' + esc(l.bruto.slice(0, 60)) : ''}</small></span>
      <b class="mov-val ${l.tipo === 'receita' ? 'pos' : ''}">${l.tipo === 'receita' ? '+' : '−'}${din(l.valor)}</b></div>
    <form class="form" data-f="modal">
      <label>Categoria<span>${seletorCat('name="categoria" id="ps-cat"', 'tipo:' + l.tipo, l.categoria)}</span></label>
      <label>Subcategoria<span id="ps-sub">${campoSub('name="subcategoria"', l.categoria, sug, 'ps-dl')}</span></label>
      ${sug ? `<p class="muted small full" style="margin:0">Sugestão pelo histórico: <b>${esc(sug)}</b></p>` : ''}
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Parar</button>
        <button type="button" class="btn" data-a="psPular" data-v="${esc(l.id)}|${n}">Pular</button><button class="btn pri">Salvar e próximo</button></div>
    </form>`, d => {
    const cat = String(d.categoria || '').trim() || l.categoria, sub = String(d.subcategoria || '').trim();
    if (!subValida(cat, sub)) { avisoSub(cat); return false; }
    if (cat !== l.categoria) l.catManual = true;
    l.categoria = cat; if (sub) l.subcategoria = sub; else delete l.subcategoria;
    salvar();
    setTimeout(() => { preencherSubs(n + 1); }, 0);
  });
  $('#modal-body form').addEventListener('change', e => { if (e.target.id === 'ps-cat') $('#ps-sub').innerHTML = campoSub('name="subcategoria"', e.target.value, '', 'ps-dl'); });
}

/* ---------- 6/7. Regras fixas de categoria ----------
   Guardadas no cadastro da categoria de destino: regras: [{ texto, sub }]. Valem antes do histórico em todo lugar
   que sugere categoria (triagem, importação do banco, revisão, chat). */
function cadastroDe(nome) {
  const info = infoCat(nome) || garantirCadastro(nome); if (!info) return null;
  db.categorias = db.categorias || [];
  let c = db.categorias.find(x => x.id === info.id);
  if (!c) { c = { ...info }; delete c.padrao; db.categorias.push(c); }
  versaoCats++;
  return c;
}
function todasRegras() {
  const out = [];
  listaCategorias().forEach(c => (Array.isArray(c.regras) ? c.regras : []).forEach((r, k) => {
    const t = semAcentoApp(String(r?.texto || '')).trim();
    if (t.length >= 3) out.push({ texto: t, original: String(r.texto), sub: String(r.sub || ''), categoria: c.nome, tipo: c.tipo, k });
  }));
  return out.sort((a, b) => b.texto.length - a.texto.length);   // a mais específica primeiro
}
function regraPara(i) {
  if (!i) return null;
  const txt = semAcentoApp(`${i.bruto || ''} ${i.desc || ''} ${i.memo || ''}`);
  const r = todasRegras().find(r => (r.tipo === 'ambos' || r.tipo === i.tipo) && txt.includes(r.texto));
  return r ? { categoria: r.categoria, ...(r.sub && subsDe(r.categoria).includes(r.sub) ? { subcategoria: r.sub } : {}), regra: true } : null;
}
function modalRegras(pre = {}) {
  const rs = todasRegras();
  abrirModal(`<h2>📏 Regras de categoria</h2>
    <p class="muted" style="margin-top:-6px">"Sempre que o texto do banco ou a descrição tiver…, use esta categoria". Valem antes do histórico na importação e nas sugestões.</p>
    ${rs.length ? `<div class="regras-lista">${rs.map(r => `<div class="pl-linha"><span>“${esc(r.original)}”<small>→ ${esc(r.categoria)}${r.sub ? ' › ' + esc(r.sub) : ''}</small></span>
      <button type="button" class="x" data-a="regraApagar" data-v="${esc(r.categoria)}|${r.k}" aria-label="Apagar regra">✕</button></div>`).join('')}</div>` : ''}
    <form class="form" data-f="modal">
      <label class="full">Texto contém<input name="texto" required minlength="3" value="${esc(pre.texto || '')}" placeholder="ex.: UNIFIQUE"></label>
      <label>Categoria<span>${seletorCat('name="categoria" id="rg-cat"', 'todas', pre.categoria || '')}</span></label>
      <label>Subcategoria<span id="rg-sub">${campoSub('name="sub"', pre.categoria || '', pre.sub || '', 'rg-dl')}</span></label>
      <label class="full chk"><input type="checkbox" name="aplicar" checked> Aplicar também nos lançamentos que já existem (menos os que você mudou à mão)</label>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Fechar</button><button class="btn pri">Adicionar regra</button></div>
    </form>`, d => {
    const texto = String(d.texto || '').trim(), cat = String(d.categoria || '').trim(), sub = String(d.sub || '').trim();
    if (semAcentoApp(texto).length < 3 || !cat) { alert('Escreva o texto (3 letras ou mais) e escolha a categoria.'); return false; }
    const c = cadastroDe(cat); if (!c) return false;
    c.regras = (Array.isArray(c.regras) ? c.regras : []).filter(r => semAcentoApp(r.texto) !== semAcentoApp(texto)).concat({ texto, sub });
    let n = 0;
    if (d.aplicar) db.lancamentos.forEach(l => {
      if (l.catManual || ehTransf(l)) return;
      const r = regraPara(l); if (!r || r.categoria !== cat) return;
      if (l.categoria !== cat || (r.subcategoria && l.subcategoria !== r.subcategoria)) { l.categoria = cat; if (r.subcategoria) l.subcategoria = r.subcategoria; n++; }
    });
    salvar();
    setTimeout(() => { modalRegras(); if (n) reagir('feliz', `Regra criada e aplicada em ${n} lançamento${n > 1 ? 's' : ''}! 📏`); }, 0);
  });
  $('#modal-body form').addEventListener('change', e => { if (e.target.id === 'rg-cat') $('#rg-sub').innerHTML = campoSub('name="sub"', e.target.value, '', 'rg-dl'); });
}
function apagarRegra(v) {
  const [nome, k] = String(v).split('|'), c = cadastroDe(nome); if (!c || !Array.isArray(c.regras)) return;
  if (!confirm('Apagar esta regra? (os lançamentos continuam como estão)')) return;
  c.regras = c.regras.filter((_, i) => i !== +k);
  salvar(); modalRegras();
}

/* ---------- 8. Limite por categoria (despesas do mês) ---------- */
function limites(mes = ui.mes) {
  const gasto = {};
  lancMes(mes).filter(l => l.tipo === 'despesa' && contaNoSaldo(l)).forEach(l => { gasto[l.categoria] = (gasto[l.categoria] || 0) + l.valor; });
  return listaCategorias().filter(c => Number(c.limite) > 0).map(c => ({ nome: c.nome, limite: Number(c.limite), gasto: gasto[c.nome] || 0 }))
    .map(x => ({ ...x, uso: x.gasto / x.limite })).sort((a, b) => b.uso - a.uso);
}
function cartaoLimites() {
  const ls = limites();
  if (!ls.length) return `<div class="card lim-card"><div class="topo secao"><h2>🎯 Limites do mês</h2></div>
    <p class="muted small" style="margin:0 0 8px">Defina quanto quer gastar por mês em cada categoria e acompanhe aqui.</p>
    <button class="btn mini" data-a="limitesEditar">Definir limites</button></div>`;
  return `<div class="card lim-card"><div class="topo secao"><h2>🎯 Limites do mês</h2><button class="link" data-a="limitesEditar">Editar</button></div>
    ${ls.map(x => `<div class="lim-linha ${x.uso >= 1 ? 'estourou' : x.uso >= 0.8 ? 'alto' : ''}">
      <div class="pl-linha"><span>${iconeCat(x.nome, 'despesa')} ${esc(x.nome)}<small>${din(x.gasto)} de ${din(x.limite)}${x.uso >= 1 ? ' · passou ' + din(x.gasto - x.limite) : ' · faltam ' + din(x.limite - x.gasto)}</small></span><b>${Math.round(x.uso * 100)}%</b></div>
      <div class="pl-barra ${x.uso >= 0.8 ? 'alto' : ''}"><i style="width:${Math.min(100, x.uso * 100).toFixed(0)}%"></i></div></div>`).join('')}</div>`;
}
function modalLimites() {
  const cats = listaCategorias().filter(c => c.tipo !== 'receita' && c.nome !== TRANSF);
  const media = {};
  [1, 2, 3].forEach(k => lancMes(mesDesloc(mesAtual(), -k)).filter(l => l.tipo === 'despesa' && contaNoSaldo(l)).forEach(l => { media[l.categoria] = (media[l.categoria] || 0) + l.valor / 3; }));
  abrirModal(`<h2>🎯 Limites por categoria</h2>
    <p class="muted" style="margin-top:-6px">Quanto quer gastar por mês. Vazio = sem limite. Ao lado, a média dos últimos 3 meses.</p>
    <form class="form" data-f="modal"><div class="lim-tabela full">
      ${cats.map((c, k) => `<label class="lim-ed"><span>${iconeCat(c.nome, 'despesa')} ${esc(c.nome)}<small>média ${din(media[c.nome] || 0)}</small></span>
        <input name="lim${k}" type="number" min="0" step="10" inputmode="decimal" value="${Number(c.limite) > 0 ? Number(c.limite) : ''}" placeholder="—"></label>`).join('')}
    </div>
    <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div></form>`, d => {
    cats.forEach((c, k) => {
      const v = Math.max(0, parseValor(d['lim' + k] || '0'));
      if ((Number(c.limite) || 0) === v) return;
      const cad = cadastroDe(c.nome); if (!cad) return;
      if (v) cad.limite = v; else delete cad.limite;
    });
    salvar(); render();
  });
}

/* ---------- 9. Backup semanal no Google Drive (pela ponte) ---------- */
const semanaISO = (d = new Date()) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const dia = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - dia); const ini = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return `${x.getUTCFullYear()}-S${String(Math.ceil(((x - ini) / 864e5 + 1) / 7)).padStart(2, '0')}`;
};
let backupRodando = false;
async function backupDrive(forcar) {
  if (backupRodando || App.modo !== 'nuvem' || !cfgCidades().url || !db.lancamentos.length) return;
  const est = lerLS('apg-backup-drive', {});
  if (!forcar && (est.semana === semanaISO() || lerLS('apg-ponte-versao', 0) < PONTE_ESPERADA)) return;
  backupRodando = true;
  try {
    const j = await chamarPonte({ acao: 'backup', semana: semanaISO(), dados: JSON.stringify(db) }, 90000);
    gravarLS('apg-backup-drive', { semana: semanaISO(), em: new Date().toISOString(), arquivo: j.arquivo || '', pasta: j.pasta || '' });
    if (forcar) reagir('feliz', 'Backup guardado no Drive! 💾');
  } catch (e) {
    gravarLS('apg-backup-drive', { ...est, erro: e.message, tentou: new Date().toISOString() });
    if (forcar) alert('Não consegui guardar no Drive: ' + e.message);
  } finally { backupRodando = false; if (ui.aba === 'dados') renderSeguro(); }
}
function agendarBackupDrive() { setTimeout(() => backupDrive(false), 4000); }
function cartaoBackupDrive() {
  if (App.modo !== 'nuvem') return '';
  const est = lerLS('apg-backup-drive', {});
  return `<div class="card"><h2>💾 Backup automático no Drive</h2>
    <p class="muted">Uma vez por semana o app guarda um backup na pasta <b>Meu Controle - backups</b> do Google Drive (ficam os 8 mais novos).</p>
    <p class="small" style="margin:0 0 10px">${est.em ? `Último: ${fmtQuando(est.em)}${est.pasta ? ` · <a href="${esc(est.pasta)}" target="_blank" rel="noopener">abrir a pasta</a>` : ''}` : 'Ainda não foi feito.'}
      ${est.erro && (!est.em || est.tentou > est.em) ? `<br><span class="neg">⚠️ ${esc(est.erro)}</span>` : ''}</p>
    ${ponteDesatualizada() ? '<p class="tri-aviso">Precisa atualizar a ponte primeiro. <button class="link" data-a="ponteAtualizar">Como fazer</button></p>' : ''}
    <button class="btn" data-a="backupAgora" ${backupRodando ? 'disabled' : ''}>${backupRodando ? 'Guardando…' : '💾 Fazer backup agora'}</button></div>`;
}

/* ---------- 11. Cartão na Conta corrente: fatura em vez de "saldo" ---------- */
function heroCartao(c, noPeriodo, mesTxt) {
  const conta = (typeof cacheBancos !== 'undefined' && cacheBancos?.contas || []).find(x => x.tipo === 'CREDIT' && noPeriodo.some(m => m.l.contaPluggy === x.id))
    || (typeof cacheBancos !== 'undefined' && cacheBancos?.contas || []).find(x => x.tipo === 'CREDIT' && db.lancamentos.some(l => l.contaPluggy === x.id && chaveConta(l) === c.chave));
  const gastos = soma(noPeriodo.filter(x => x.l.tipo === 'despesa' && !ehTransf(x.l)), x => x.l.valor);
  const pagos = soma(noPeriodo.filter(x => x.l.tipo === 'receita' && ehTransf(x.l)), x => x.l.valor);
  const estornos = soma(noPeriodo.filter(x => x.l.tipo === 'receita' && !ehTransf(x.l)), x => x.l.valor);
  const f = conta && faturaAtual(conta);
  return `<div class="hero compacto">
      <div class="hero-txt">
        <div class="rot">Compras no cartão ${mesTxt} · ${esc(nomeConta(c))} ${botaoOlho()}</div>
        <div class="saldo-val">${din(gastos - estornos)}</div>
        <div class="chips">
          ${f ? `<span class="chip">Fatura ${f.aberta ? 'atual' : ''} <b>${din(f.total || 0)}</b> · vence ${fmtData(f.vencimento)}</span>` : ''}
          ${pagos ? `<span class="chip">Pagamentos de fatura <b>${din(pagos)}</b></span>` : ''}
          ${estornos ? `<span class="chip">Estornos <b>${din(estornos)}</b></span>` : ''}
        </div>
        ${conta ? linhaConfereFatura(conta) : ''}
      </div></div>`;
}

/* ---------- 14. O que mudou desde a última visita (Início do computador) ---------- */
const visita = (() => {
  const v = lerLS('apg-visita', {}), agora = Date.now();
  // Conta como "visita nova" depois de 1 hora fora; a anterior é a referência do "desde".
  if (!v.ultima || agora - v.ultima > 3600e3) { v.anterior = v.ultima || 0; }
  v.ultima = agora; gravarLS('apg-visita', v);
  return v;
})();
function oQueMudou() {
  const itens = [];
  if (visita.anterior) {
    const dia = new Date(visita.anterior); const desde = isoData(dia.getFullYear(), dia.getMonth() + 1, dia.getDate());
    const novos = db.lancamentos.filter(l => l.loteEm && l.loteEm >= desde && l.origem).length;
    if (novos) itens.push(['🏦', `${novos} lançamento${novos > 1 ? 's' : ''} do banco`, 'aba', 'financas']);
  }
  const pend = typeof lerAuto === 'function' ? lerAuto().pendentes || 0 : 0;
  if (pend) itens.push(['⏳', `${pend} pendente${pend > 1 ? 's' : ''} no banco`, 'aba', 'financas']);
  // Os textos já vão escapados (o valor vem com o HTML do din, para o "olho" esconder).
  itens.forEach(x => { x[1] = esc(x[1]); });
  aumentosAssin().forEach(a => itens.push(['📈', `${esc(a.nome)}: ${din(a.antes)} → ${din(a.valor)}`, 'assinaturas']));
  faturasComDiferenca().forEach(x => itens.push(['⚠️', `Fatura ${esc(nomeContaPl(x.c))} não bate (${din(Math.abs(x.r.dif))})`, 'verCartaoApp', x.c.id]));
  limites(mesAtual()).filter(x => x.uso >= 0.8).forEach(x => itens.push([x.uso >= 1 ? '🔴' : '🟡', `${esc(x.nome)}: ${Math.round(x.uso * 100)}% do limite`, 'aba', 'financas']));
  if (!itens.length) return '';
  const quando = visita.anterior ? `Desde ${fmtQuando(new Date(visita.anterior).toISOString())}` : 'Agora';
  return `<div class="mudou"><span class="mudou-rot">${quando}:</span>${itens.map(([ic, t, a, v]) =>
    `<button class="chip" data-a="${a}" ${v !== undefined ? `data-v="${esc(v)}"` : ''}>${ic} ${t}</button>`).join('')}</div>`;
}

/* ---------- compromissos do Início (lista e Destaques do celular) ---------- */
function compromissosQol() {
  const out = [];
  if (ponteDesatualizada()) out.push({ ic: '🔧', titulo: 'Atualize a ponte do Google', sub: 'Versão nova (backup no Drive e chaves guardadas) · toque para ver como', acao: 'ponteAtualizar', cls: 'alerta' });
  faturasComDiferenca().forEach(x => out.push({ ic: '⚠️', titulo: `Fatura ${esc(nomeContaPl(x.c))}: ${x.r.dif > 0 ? 'faltam' : 'sobram'} ${din(Math.abs(x.r.dif))} no app`,
    sub: `banco ${din(x.r.banco)} × app ${din(x.r.noApp)} · fechou ${fmtData(x.r.ate)}`, acao: 'verCartaoApp', v: x.c.id, cls: 'alerta' }));
  aumentosAssin().forEach(a => out.push({ ic: '📈', titulo: `${esc(a.nome)} aumentou`, sub: `${din(a.antes)} → ${din(a.valor)} · toque para ver as assinaturas`, acao: 'assinAumentoVisto', v: a.k + '|' + a.valor }));
  limites(mesAtual()).filter(x => x.uso >= 0.8).forEach(x => out.push({ ic: x.uso >= 1 ? '🔴' : '🟡', titulo: `${esc(x.nome)}: ${Math.round(x.uso * 100)}% do limite`,
    sub: `${din(x.gasto)} de ${din(x.limite)} em ${NOMES_MES[+mesAtual().slice(5) - 1]}`, acao: 'aba', v: 'financas', cls: x.uso >= 1 ? 'alerta' : '' }));
  return out;
}

/* ---------- 10. Atalhos de teclado (computador) ---------- */
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  const alvo = e.target;
  if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
  if (typeof modal !== 'undefined' && modal.open) return;
  if (typeof App === 'undefined' || !['nuvem', 'local'].includes(App.modo)) return;
  const agir = (a, v) => { e.preventDefault(); const r = acoes[a](v); if (!(r instanceof Promise) && !modal.open) { salvar(); render(); } };
  if (e.key === 'n' || e.key === 'N') return agir('novoLanc', 'despesa');
  if (e.key === 'r' || e.key === 'R') return agir('novoLanc', 'receita');
  if (e.key === '/') { e.preventDefault(); if (ui.aba !== 'financas') { ui.aba = 'financas'; render(); } $('#busca-lanc')?.focus(); return; }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ['financas', 'contas'].includes(ui.aba)) return agir('mes', e.key === 'ArrowLeft' ? -1 : 1);
  if (e.key === '?') return agir('atalhos');
});
function modalAtalhos() {
  abrirModal(`<h2>⌨️ Atalhos do teclado</h2>
    <div class="atalhos-lista">
      <div><kbd>N</kbd> Novo gasto</div><div><kbd>R</kbd> Nova receita</div><div><kbd>/</kbd> Buscar no extrato</div>
      <div><kbd>←</kbd> <kbd>→</kbd> Mês anterior / próximo (Finanças e Conta corrente)</div><div><kbd>Esc</kbd> Fechar a janela</div><div><kbd>?</kbd> Esta ajuda</div>
    </div>
    <div class="modal-acoes"><button type="button" class="btn pri" data-a="fecharModal">Fechar</button></div>`);
}

/* ---------- 12. Arrastar no extrato (celular): para a esquerda apaga, para a direita edita ---------- */
(() => {
  let ini = null;
  document.addEventListener('touchstart', e => {
    const m = e.target.closest('.movs .mov[data-v]'); if (!m || e.touches.length !== 1) { ini = null; return; }
    ini = { m, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, lado: false };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!ini) return;
    const dx = e.touches[0].clientX - ini.x, dy = e.touches[0].clientY - ini.y;
    if (!ini.lado) { if (Math.abs(dy) > 12) { ini = null; return; } if (Math.abs(dx) < 12) return; ini.lado = true; }
    e.preventDefault();
    ini.dx = Math.max(-140, Math.min(140, dx));
    ini.m.style.transform = `translateX(${ini.dx}px)`;
    ini.m.classList.toggle('arr-apagar', ini.dx < -80); ini.m.classList.toggle('arr-editar', ini.dx > 80);
  }, { passive: false });
  const fim = () => {
    if (!ini) return;
    const { m, dx, lado } = ini; ini = null;
    m.style.transform = ''; m.classList.remove('arr-apagar', 'arr-editar');
    if (!lado) return;
    const id = m.dataset.v;
    m.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
    setTimeout(() => {
      if (dx < -80) { const antes = fotoDesfazer(); acoes.apagarLanc(id); salvar(); render(); conferirDesfazer(antes); }
      else if (dx > 80) acoes.editarLanc(id);
    }, 0);
  };
  document.addEventListener('touchend', fim); document.addEventListener('touchcancel', fim);
})();

const acoesQol = {
  verCartaoApp: v => {
    const l = db.lancamentos.filter(x => x.contaPluggy === v).sort((a, b) => b.data.localeCompare(a.data))[0];
    if (l) { ui.conta = chaveConta(l); ui.contaTudo = false; ui.mes = l.data.slice(0, 7); }
    ui.aba = 'contas';
  },
  faturaCerta: v => { const ok = lerLS('apg-fatura-ok', []); if (!ok.includes(v)) gravarLS('apg-fatura-ok', ok.concat(v).slice(-30)); },
  assinaturas: () => modalAssinaturas(),
  assinAumentoVisto: v => { const ok = lerLS('apg-assin-ok', []); if (!ok.includes(v)) gravarLS('apg-assin-ok', ok.concat(v).slice(-100)); modalAssinaturas(); },
  ponteAtualizar: () => modalPonte(),
  desfazer: () => desfazer(),
  preencherSubs: () => preencherSubs(0),
  psPular: v => { const [id, n] = String(v).split('|'); pularSubs.add(id); fecharModal(); setTimeout(() => preencherSubs((+n || 0) + 1), 0); },
  regras: () => modalRegras(),
  regraApagar: v => apagarRegra(v),
  regraDeLanc: v => { const l = db.lancamentos.find(x => x.id === v); modalRegras(l ? { texto: inicioMov(l.bruto || l.desc) || chaveMov(l.desc), categoria: l.categoria, sub: l.subcategoria || '' } : {}); },
  limitesEditar: () => modalLimites(),
  backupAgora: () => backupDrive(true),
  atalhos: () => modalAtalhos(),
  novoGasto: () => modalLanc(null, 'despesa'),
};
