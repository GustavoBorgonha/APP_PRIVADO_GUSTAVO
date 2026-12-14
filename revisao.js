'use strict';
/* =========================================================
   Revisão por categoria (estilo triagem) e Conta corrente.
   Carregado antes do app.js: só usa coisas do app.js (db, ui, esc,
   seletorCat, memoriaHistorico…) quando as funções são chamadas.
   ========================================================= */

/* ---------- Revisão por categoria ----------
   Escolhe período + categoria e revisa lançamento por lançamento: trocar a categoria
   (ou a descrição) e confirmar, ou pular. O app sugere a categoria pelo histórico
   (sem contar a própria categoria revisada, para não sugerir "Outros" de novo). */
const lancPorId = id => db.lancamentos.find(l => l.id === id);
// Último filtro usado (período e categoria): fica guardado nesta sessão do navegador e volta ao "Trocar filtro".
const CHAVE_REV = 'apg-rev-filtro';
function ultimoFiltroRev() {
  try { return JSON.parse(sessionStorage.getItem(CHAVE_REV)) || null; } catch (e) { return null; }
}
function guardarFiltroRev(f) {
  try { sessionStorage.setItem(CHAVE_REV, JSON.stringify(f)); } catch (e) { /* sem armazenamento */ }
}
const inicioDoMes = m => m + '-01';

function iniciarRevisao(d) {
  const de = d.de || '0000-01-01', ate = d.ate || '9999-12-31', categoria = d.categoria, subFiltro = String(d.subcategoria || '').trim();
  // Texto (como a busca do extrato: descrição, texto do banco, valor…). "Em todas as categorias" usa só o texto e o período.
  const texto = String(d.texto || '').trim(), todas = !!d.todas;
  if (todas && !texto) { alert('Escreva o texto para procurar em todas as categorias (ex.: o nome de uma pessoa ou loja).'); return false; }
  if (!todas && !categoria) { alert('Escolha a categoria para revisar.'); return false; }
  const ids = db.lancamentos.filter(l => l.data >= de && l.data <= ate && (todas || (l.categoria === categoria &&
    (!subFiltro || (subFiltro === '(sem)' ? !subsDe(l.categoria).includes(l.subcategoria) : l.subcategoria === subFiltro)))) &&
    (!texto || casaBusca(l, texto)))
    .sort((a, b) => b.data.localeCompare(a.data)).map(l => l.id);
  if (!ids.length) { alert(`Não há lançamentos ${todas ? '' : `em "${categoria}${subFiltro ? ' › ' + subFiltro : ''}" `}${texto ? `com "${texto}" ` : ''}nesse período.`); return false; }
  const sug = {};
  if (!todas) {
    const sugerir = memoriaHistorico(l => l.categoria !== categoria);
    ids.forEach(id => {
      const l = lancPorId(id), s = sugerir({ ...l, bruto: l.bruto || '' });
      if (s && s.categoria && s.categoria !== categoria) sug[id] = s.categoria;
    });
  }
  guardarFiltroRev({ de: d.de || '', ate: d.ate || '', categoria, subcategoria: subFiltro, texto, todas });
  ui.revisao = { de: d.de || '', ate: d.ate || '', categoria: todas ? '' : categoria, subcategoria: todas ? '' : subFiltro, texto, todas, filtro: '', lote: {}, ids, estado: {}, edit: {}, sug, mostrar: 10 };
  return true;
}

// Subcategoria já escolhida no cartão: a do lançamento (se continua na mesma categoria e é cadastrada) ou a do histórico.
const subDoCartao = (l, cat) => (cat === l.categoria && subsDe(cat).includes(l.subcategoria) ? l.subcategoria : '') || subPeloHistorico({ ...l, categoria: cat });
function cartaoRevisao(l) {
  const r = ui.revisao, e = r.edit[l.id] || {}, sug = r.sug[l.id];
  const campo = f => `data-c="rev" data-i="${esc(l.id)}" data-f="${f}"`;
  return `<div class="card tri rev">
    <div class="tri-topo">
      <span class="mov-ic ${tipoMov(l.tipo)}">${iconeCat(e.categoria || sug || l.categoria, l.tipo)}</span>
      <div class="tri-orig"><small>${fmtData(l.data)}${l.hora ? ' · ' + esc(l.hora) : ''}${rotuloOrigem(l) ? ' · ' + esc(rotuloOrigem(l)) : ''}</small>
        <span>${esc(l.bruto || l.desc)}</span>${linhaDetalhes(l)}</div>
      <strong class="tri-valor ${l.tipo === 'receita' ? 'pos' : ''}">${l.tipo === 'receita' ? '+' : '−'} ${din(l.valor)}</strong>
    </div>
    ${sug ? `<p class="rev-sug">💡 Pelo seu histórico, parece <b>${esc(sug)}</b>. Já deixei escolhido.</p>` : ''}
    <div class="tri-campos">
      <label class="larga">Descrição<input ${campo('desc')} value="${esc(e.desc ?? l.desc)}"></label>
      <label class="larga">Categoria${seletorCat(campo('categoria'), 'tipo:' + l.tipo, e.categoria || sug || l.categoria)}</label>
      <label class="larga">Subcategoria${campoSub(campo('subcategoria'), e.categoria || sug || l.categoria, e.subcategoria ?? subDoCartao(l, e.categoria || sug || l.categoria), 'rev-sub-' + esc(l.id))}</label>
    </div>
    <div class="tri-acoes">
      <span class="muted small" style="margin-right:auto">Hoje: ${iconeCat(l.categoria, l.tipo)} ${esc(nomeCatSub(l))}</span>
      <button class="btn" data-a="revPular" data-v="${esc(l.id)}">Pular</button>
      <button class="btn pri" data-a="revConfirmar" data-v="${esc(l.id)}">✓ Confirmar</button>
    </div>
  </div>`;
}

function vRevisao() {
  const r = ui.revisao;
  const volta = `<button class="btn mini voltar" data-a="aba" data-v="financas">${IC.voltar} Finanças</button>`;
  if (!r) {
    const hojeISO = hoje(), tresMeses = inicioDoMes(mesDesloc(mesAtual(), -2));
    const ult = ultimoFiltroRev() || { de: tresMeses, ate: hojeISO, categoria: 'Outros' };
    return `
      <div class="topo"><div>${volta}<h1 style="margin-top:10px">Revisar categoria</h1>
        <p class="sub" style="margin:0">Escolha o período e a categoria. Você revisa os lançamentos um a um, como na triagem.</p></div></div>
      <div class="card" style="max-width:640px">
        <form class="form" data-f="revisaoInicio">
          <label>De<input type="date" name="de" value="${esc(ult.de)}"></label>
          <label>Até<input type="date" name="ate" value="${esc(ult.ate)}"></label>
          <label class="full">Categoria${seletorCat('name="categoria" id="rev-cat"', 'periodo', ult.categoria || 'Outros', 'Escolha a categoria')}</label>
          <label class="full">Texto <small class="muted">(opcional: descrição, texto do banco ou valor)</small><input name="texto" value="${esc(ult.texto || '')}" placeholder="🔎 ex.: Sara, Uber, iFood" autocomplete="off"></label>
          <label class="full" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="todas" ${ult.todas ? 'checked' : ''} style="margin:0"> Em todas as categorias (usa só o texto e o período)</label>
          <label class="full">Subcategoria <small class="muted">(opcional; "(sem)" = só os sem subcategoria)</small><span id="rev-sub-caixa">${campoSub('name="subcategoria"', ult.categoria || 'Outros', ult.subcategoria || '', 'rev-sub-filtro', { filtro: true })}</span></label>
          <div class="acoes full rev-atalhos">
            <span class="muted small">Período rápido:</span>
            <button type="button" class="btn mini" data-a="revPeriodo" data-v="mes">Este mês</button>
            <button type="button" class="btn mini" data-a="revPeriodo" data-v="3">3 meses</button>
            <button type="button" class="btn mini" data-a="revPeriodo" data-v="ano">Este ano</button>
            <button type="button" class="btn mini" data-a="revPeriodo" data-v="tudo">Tudo</button>
          </div>
          <div class="modal-acoes full"><button class="btn pri">Começar revisão</button></div>
        </form>
      </div>`;
  }
  const lancs = r.ids.map(lancPorId).filter(Boolean);
  const pend = pendentesRev(r), todosPend = lancs.filter(l => !r.estado[l.id]).length;
  const feitos = lancs.length - pend.length;
  const mudou = lancs.filter(l => r.estado[l.id] === 'mudou').length, pulou = lancs.filter(l => r.estado[l.id] === 'pulado').length;
  const comSug = pend.filter(l => r.sug[l.id]).length;
  const periodo = r.de || r.ate ? `${r.de ? fmtData(r.de) : 'início'} a ${r.ate ? fmtData(r.ate) : 'hoje'}` : 'todo o período';
  return `
    <div class="topo">
      <div>${volta}<h1 style="margin-top:10px">Revisar categoria</h1>
        <p class="sub" style="margin:0"><span class="selo">${r.todas ? '🗂️ Todas as categorias' : `${iconeCat(r.categoria, 'despesa')} ${esc(r.categoria)}${r.subcategoria ? ' › ' + esc(r.subcategoria) : ''}`}</span>
          ${r.texto ? `<span class="selo">🔎 "${esc(r.texto)}"</span>` : ''} ${periodo}</p></div>
      <div class="acoes">${comSug ? `<button class="btn pri" data-a="revAplicarSug">⚡ Aplicar sugestões (${comSug})</button>` : ''}
        ${pend.length > 1 ? `<button class="btn" data-a="revPularTodos">Pular todos (${pend.length})</button>` : ''}
        <button class="btn" data-a="revNova">Trocar filtro</button>
        <button class="btn" data-a="revEncerrar">Encerrar revisão</button></div>
    </div>
    <div class="card tri-progresso">
      <div class="linha" style="margin:0 0 8px"><strong>${feitos} de ${lancs.length} revisados</strong>
        <span class="muted">${mudou} ${mudou === 1 ? 'mudou' : 'mudaram'} · ${pulou} ${pulou === 1 ? 'pulado' : 'pulados'}</span></div>
      <div class="barra"><i style="width:${lancs.length ? feitos / lancs.length * 100 : 0}%"></i></div>
    </div>
    ${todosPend ? cartaoLoteRev(r, pend) : ''}
    ${pend.length ? `<div class="tri-lista">${pend.slice(0, r.mostrar).map(cartaoRevisao).join('')}</div>
      ${pend.length > r.mostrar ? `<div class="acoes" style="justify-content:center;margin:-2px 0 16px">
        <button class="btn" data-a="revMais">Mostrar mais (${pend.length - r.mostrar} restantes)</button></div>` : ''}`
      : todosPend ? `<div class="card vazio">Nenhum lançamento com "${esc(r.filtro)}". <button class="link" data-a="revLimparFiltro">Limpar o filtro</button></div>`
      : `<div class="card vazio">${panda('feliz')}<strong style="color:var(--text);font-size:17px">Revisão concluída!</strong><br>
          ${mudou} ${mudou === 1 ? 'lançamento mudou' : 'lançamentos mudaram'} de categoria ou descrição.
          <div class="acoes" style="justify-content:center;margin-top:14px"><button class="btn pri" data-a="revNova">Revisar outra categoria</button></div></div>`}`;
}

// Pendentes que passam no filtro de texto de dentro da tela.
const pendentesRev = r => r.ids.map(lancPorId).filter(l => l && !r.estado[l.id] && (!r.filtro || casaBusca(l, r.filtro)));
// "Tudo de um texto só": filtra os cartões por texto e aplica categoria/subcategoria/descrição em todos os filtrados.
function cartaoLoteRev(r, pend) {
  const lt = r.lote || {};
  return `<div class="card rev-lote">
    <input type="search" id="rev-filtro" value="${esc(r.filtro || '')}" placeholder="🔎 Filtrar estes lançamentos por texto (ex.: Sara, Uber, 45,90)" aria-label="Filtrar por texto" autocomplete="off">
    ${r.filtro ? `<p class="muted small" style="margin:8px 0 0">${pend.length} lançamento${pend.length === 1 ? '' : 's'} com "${esc(r.filtro)}".</p>` : ''}
    <details class="rev-lote-det" ${lt.aberto || r.filtro ? 'open' : ''}><summary>⚡ Aplicar em todos os ${pend.length} ${r.filtro ? 'filtrados' : 'que faltam'}</summary>
      <div class="rev-lote-campos">
        <label>Categoria${seletorCat('id="rev-lote-cat"', 'mover:', lt.categoria || '', 'Categoria para todos')}</label>
        <label>Subcategoria<span id="rev-lote-sub">${campoSub('id="rev-lote-subsel"', lt.categoria || '', lt.sub || '', '')}</span></label>
        <label class="larga">Descrição <small class="muted">(opcional; vazio = mantém a de cada um)</small><input id="rev-lote-desc" value="${esc(lt.desc || '')}" autocomplete="off"></label>
      </div>
      <div class="acoes"><button class="btn pri" data-a="revLote" ${pend.length ? '' : 'disabled'}>Aplicar em ${pend.length}</button></div>
    </details>
  </div>`;
}

// Aplica a escolha de um cartão no lançamento.
function aplicarRevisao(id, usarSug = true) {
  const r = ui.revisao, l = lancPorId(id); if (!l) return;
  const e = r.edit[id] || {};
  const categoria = e.categoria || (usarSug && r.sug[id]) || l.categoria, desc = String(e.desc ?? l.desc).trim() || l.desc;
  const sub = String(e.subcategoria ?? subDoCartao(l, categoria)).trim();
  if (!subValida(categoria, sub)) { avisoSub(categoria); return false; }
  const mudou = categoria !== l.categoria || desc !== l.desc || sub !== (l.subcategoria || '');
  l.categoria = categoria; l.desc = desc;
  if (sub) l.subcategoria = sub; else delete l.subcategoria;
  r.estado[id] = mudou ? 'mudou' : 'ok';
}

document.addEventListener('change', e => {
  if (e.target.id === 'rev-cat' && $('#rev-sub-caixa')) $('#rev-sub-caixa').innerHTML = campoSub('name="subcategoria"', e.target.value, '', 'rev-sub-filtro', { filtro: true });
});
// Filtro de texto de dentro da tela (redesenha enquanto digita e devolve o foco) e campos do "aplicar em todos".
let tempoRevFiltro;
document.addEventListener('input', e => {
  const r = ui.revisao; if (!r) return;
  if (e.target.id === 'rev-lote-desc') { r.lote = { ...(r.lote || {}), desc: e.target.value }; return; }
  if (e.target.id !== 'rev-filtro') return;
  clearTimeout(tempoRevFiltro);
  const v = e.target.value;
  tempoRevFiltro = setTimeout(() => {
    r.filtro = v.trim(); r.mostrar = 10; render();
    const inp = $('#rev-filtro'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }, 250);
});
document.addEventListener('change', e => {
  const r = ui.revisao; if (!r) return;
  if (e.target.id === 'rev-lote-cat') {
    r.lote = { ...(r.lote || {}), categoria: e.target.value, sub: '', aberto: true };
    $('#rev-lote-sub').innerHTML = campoSub('id="rev-lote-subsel"', e.target.value, '', '');
  }
  if (e.target.id === 'rev-lote-subsel') r.lote = { ...(r.lote || {}), sub: e.target.value, aberto: true };
});
const acoesRevisao = {
  revLimparFiltro: () => { ui.revisao.filtro = ''; },
  revLote: () => {
    const r = ui.revisao, lt = r.lote || {}, alvo = pendentesRev(r);
    if (!lt.categoria) return alert('Escolha a categoria para aplicar em todos.');
    if (!subValida(lt.categoria, lt.sub || '')) return avisoSub(lt.categoria);
    const tipoCat = (infoCat(lt.categoria) || {}).tipo || 'ambos';
    const ok = alvo.filter(l => tipoCat === 'ambos' || tipoCat === l.tipo), fora = alvo.length - ok.length;
    if (!ok.length) return alert(`Nenhum lançamento é do tipo de "${lt.categoria}" (${tipoCat}).`);
    const desc = String(lt.desc || '').trim();
    if (!confirm(`Aplicar em ${ok.length} lançamento${ok.length === 1 ? '' : 's'}:\n${lt.categoria}${lt.sub ? ' › ' + lt.sub : ''}${desc ? `\nDescrição: ${desc}` : ''}` +
      `${fora ? `\n\n${fora} fica${fora === 1 ? '' : 'm'} de fora: ${fora === 1 ? 'é' : 'são'} de outro tipo (receita × despesa).` : ''}`)) return;
    ok.forEach(l => { r.edit[l.id] = { ...(r.edit[l.id] || {}), categoria: lt.categoria, subcategoria: lt.sub || '', ...(desc ? { desc } : {}) }; aplicarRevisao(l.id, false); });
    r.filtro = ''; r.lote = {};
    reagir('feliz', `${ok.length} de uma vez! ⚡`);
  },
  revConfirmar: v => { aplicarRevisao(v); },
  revPular: v => { ui.revisao.estado[v] = 'pulado'; },
  revMais: () => { ui.revisao.mostrar += 10; },
  revNova: () => { ui.revisao = null; },
  // Pular todos: os que faltam ficam como estão (nada muda neles).
  revPularTodos: () => {
    const r = ui.revisao, ids = pendentesRev(r).map(l => l.id);
    if (!confirm(`Pular ${ids.length === 1 ? 'o lançamento que falta' : `os ${ids.length} lançamentos que faltam`}?\nEles continuam com a categoria de hoje.`)) return;
    ids.forEach(id => { r.estado[id] = 'pulado'; });
  },
  // Encerrar: sai da revisão; o que já foi confirmado fica salvo, o resto não muda.
  revEncerrar: () => {
    const r = ui.revisao, falta = r ? r.ids.filter(id => !r.estado[id]).length : 0;
    if (falta && !confirm(`Encerrar a revisão?\n${falta === 1 ? '1 lançamento não revisado continua' : `${falta} lançamentos não revisados continuam`} como está. O que você já confirmou fica salvo.`)) return;
    ui.revisao = null; ui.aba = 'financas';
  },
  revAplicarSug: () => {
    // Só os que já têm subcategoria certa na categoria sugerida (pelo histórico); os outros ficam para você escolher.
    const r = ui.revisao, ids = r.ids.filter(id => !r.estado[id] && r.sug[id] && !(r.edit[id] && r.edit[id].categoria) && subValida(r.sug[id], subDoCartao(lancPorId(id), r.sug[id])));
    if (!ids.length) return alert('Nenhuma sugestão com subcategoria conhecida. Escolha nos cartões.');
    if (!confirm(`Aplicar a sugestão do histórico em ${ids.length === 1 ? '1 lançamento' : `${ids.length} lançamentos`}?\nOs outros continuam para você revisar.`)) return;
    ids.forEach(id => aplicarRevisao(id));
    reagir('feliz', 'Tudo no lugar! 🗂️');
  },
  revPeriodo: v => {
    const f = document.querySelector('form[data-f=revisaoInicio]'); if (!f) return Promise.resolve();
    const m = mesAtual();
    f.de.value = v === 'mes' ? inicioDoMes(m) : v === '3' ? inicioDoMes(mesDesloc(m, -2)) : v === 'ano' ? m.slice(0, 4) + '-01-01' : '';
    f.ate.value = v === 'tudo' ? '' : hoje();
    return Promise.resolve();
  },
};

/* ---------- Conta corrente ----------
   Cada conta = banco + débito/crédito + titular (como veio do extrato). Mostra cada movimento,
   inclusive transferências, com o saldo depois de cada um. O saldo é calculado só com o que está
   lançado no app (começa em zero no primeiro lançamento daquela conta). */
const chaveConta = l => [l.banco || '', l.meio || '', l.titular || ''].join('|');
function contasDisponiveis() {
  const m = new Map();
  db.lancamentos.forEach(l => {
    const k = chaveConta(l), c = m.get(k) || { chave: k, banco: l.banco || '', meio: l.meio || '', titular: l.titular || '', n: 0 };
    c.n++; m.set(k, c);
  });
  return [...m.values()].sort((a, b) => (!a.banco) - (!b.banco) || b.n - a.n);
}
/* 💵 Dinheiro em casa: uma conta sem banco (banco "Dinheiro", meio "dinheiro"). Gastos em dinheiro entram nela como
   qualquer lançamento; saque e depósito são transferências (o lado do banco vira TRANSF quando acha o par); "Contar o
   dinheiro" acerta o saldo com um ajuste que fica fora de receitas/despesas. */
const DINHEIRO = { banco: 'Dinheiro', meio: 'dinheiro', titular: '' };
const ehDinheiro = l => l.meio === 'dinheiro';
const CHAVE_DINHEIRO = chaveConta(DINHEIRO);
const temDinheiro = () => db.lancamentos.some(ehDinheiro);
const saldoDinheiro = () => soma(db.lancamentos.filter(ehDinheiro), l => l.tipo === 'receita' ? l.valor : -l.valor);
const ALELO = { banco: 'Alelo', meio: 'beneficio', titular: '' };
const CHAVE_ALELO = chaveConta(ALELO);
const DIA_ALELO = 15;   // dia em que a recarga cai todo mês
const ehAlelo = l => l.meio === 'beneficio';
const temAlelo = () => db.lancamentos.some(ehAlelo);
const saldoAlelo = () => soma(db.lancamentos.filter(ehAlelo), l => l.tipo === 'receita' ? l.valor : -l.valor);
const recargasAlelo = () => db.lancamentos.filter(l => ehAlelo(l) && l.tipo === 'receita' && l.recarga).sort((a, b) => a.data.localeCompare(b.data));
// Do dia 15 em diante, enquanto a recarga do mês não foi registrada (só para quem já usa a conta Alelo).
function lembreteAlelo() {
  if (!temAlelo() || +hoje().slice(8) < DIA_ALELO) return null;
  const rs = recargasAlelo(), doMes = rs.filter(l => l.data.slice(0, 7) === mesAtual());
  const auto = doMes.find(l => l.auto && !l.conferida);
  if (auto) return { valor: auto.valor, auto };
  if (doMes.length) return null;
  return { valor: rs.length ? rs[rs.length - 1].valor : 0 };
}
/* Provisiona a recarga: todo dia 15 (e os meses que ficaram para trás, até 12) o app lança sozinho a recarga com o último valor,
   marcada "auto" até você conferir. O id é fixo por mês (alelo-rec-AAAA-MM): dois aparelhos abertos não duplicam. */
let aleloVisto = '';
function provisionarAlelo() {
  if (aleloVisto === hoje() || !['nuvem', 'local'].includes(App.modo) || App.saindo) return;
  aleloVisto = hoje();
  const rs = recargasAlelo(), ultima = rs[rs.length - 1];
  if (!ultima) return;
  const tem = new Set(rs.map(l => l.data.slice(0, 7))), dia = m => `${m}-${String(DIA_ALELO).padStart(2, '0')}`, novos = [];
  for (let m = mesDesloc(ultima.data.slice(0, 7), 1), k = 0; m <= mesAtual() && k < 12; m = mesDesloc(m, 1), k++) {
    const id = 'alelo-rec-' + m;
    if (dia(m) > hoje() || tem.has(m) || db.lancamentos.some(l => l.id === id)) continue;
    const l = { id, tipo: 'receita', desc: 'Recarga Alelo', valor: ultima.valor, data: dia(m), fixo: false, recarga: true, auto: true, ...ALELO, categoria: ultima.categoria || TRANSF };
    if (ultima.subcategoria) l.subcategoria = ultima.subcategoria;
    novos.push(l);
  }
  if (novos.length) { db.lancamentos.push(...novos); salvar(); renderSeguro(); }
}
const agendarAlelo = () => { if (aleloVisto !== hoje()) setTimeout(provisionarAlelo, 0); };
const iconeConta = c => c.meio === 'beneficio' ? '💳' : c.meio === 'dinheiro' ? '💵' : c.meio === 'credito' ? '💳' : c.banco ? '🏦' : '✍️';
// Saque (saída do banco) ou depósito (entrada no banco) pelo texto do próprio movimento do banco.
function saqueOuDeposito(x) {
  if (ehDinheiro(x)) return '';
  const t = semAcentoApp(`${x.operacao || ''} ${x.bruto || ''} ${x.desc || ''}`);
  if (x.tipo === 'despesa' && /\bsaque/.test(t)) return 'saque';
  if (x.tipo === 'receita' && /\bdeposito/.test(t) && !/pix|ted\b|doc\b|transf/.test(t)) return 'deposito';
  return '';
}
// O movimento do Dinheiro que corresponde a um saque/depósito do banco (mesmo valor, sentido contrário, até 3 dias).
const parNoDinheiro = (x, lista = db.lancamentos) => saqueOuDeposito(x) ? lista.find(d => ehDinheiro(d) && d.categoria === TRANSF && d.tipo !== x.tipo &&
  Math.abs(d.valor - x.valor) < 0.005 && Math.abs(diasEntre(d.data, x.data)) <= 3) : null;
// Do lado do Dinheiro: o saque/depósito do banco que ainda não virou transferência.
const parNoBanco = (d, banco) => db.lancamentos.find(x => x.categoria !== TRANSF && !x.catManual && x.tipo !== d.tipo && Math.abs(x.valor - d.valor) < 0.005 &&
  Math.abs(diasEntre(x.data, d.data)) <= 3 && saqueOuDeposito(x) && (!banco || chaveConta(x) === banco));
const comoTransf = l => { l.categoria = TRANSF; const s = subTransf('casa'); if (s) l.subcategoria = s; else delete l.subcategoria; };

// Campo "Conta" da janela de lançamento.
function campoConta(l) {
  const atual = l.banco || l.meio ? chaveConta(l) : '';
  const contas = contasDisponiveis().filter(c => c.banco && c.chave !== CHAVE_DINHEIRO && c.chave !== CHAVE_ALELO);
  if (atual && atual !== CHAVE_DINHEIRO && atual !== CHAVE_ALELO && !contas.some(c => c.chave === atual)) contas.push({ chave: atual, banco: l.banco || '', meio: l.meio || '', titular: l.titular || '' });
  return `<label class="full">Conta<select name="conta">
    <option value="" ${atual ? '' : 'selected'}>✍️ Sem conta (lançado à mão)</option>
    <option value="${esc(CHAVE_DINHEIRO)}" ${atual === CHAVE_DINHEIRO ? 'selected' : ''}>💵 Dinheiro em casa</option>
    <option value="${esc(CHAVE_ALELO)}" ${atual === CHAVE_ALELO ? 'selected' : ''}>💳 Alelo (fora dos totais)</option>
    ${contas.map(c => `<option value="${esc(c.chave)}" ${atual === c.chave ? 'selected' : ''}>${iconeConta(c)} ${esc(nomeConta(c))}</option>`).join('')}</select></label>`;
}
// Aplica a conta escolhida no lançamento (sem conta = tira banco/meio/titular).
function aplicarConta(l, chave) {
  if (chave === undefined || chave === (l.banco || l.meio ? chaveConta(l) : '')) return;
  if (!chave) { delete l.banco; delete l.meio; delete l.titular; return; }
  const [banco, meio, titular] = String(chave).split('|');
  Object.assign(l, { banco: banco || '', meio: meio || '', titular: titular || '' });
}

function modalSaque(dir) {
  const bancos = contasDisponiveis().filter(c => c.banco && c.meio !== 'credito' && c.meio !== 'dinheiro' && c.meio !== 'beneficio');
  const saque = dir === 'saque';
  abrirModal(`<h2>${saque ? '🏧 Saque (banco → dinheiro)' : '🏦 Depósito (dinheiro → banco)'}</h2>
    <p class="muted" style="margin-top:-6px">${saque ? 'O dinheiro sai do banco e entra no dinheiro em casa.' : 'O dinheiro sai de casa e entra no banco.'} É transferência: não conta como receita nem despesa.</p>
    <form class="form" data-f="modal">
      <label>Valor (R$)<input name="valor" type="number" step="0.01" min="0.01" required></label>
      <label>Data<input name="data" type="date" required value="${hoje()}"></label>
      <label class="full">${saque ? 'Sacado de' : 'Depositado em'}<select name="banco"><option value="">Não informar</option>
        ${bancos.map(c => `<option value="${esc(c.chave)}">${iconeConta(c)} ${esc(nomeConta(c))}</option>`).join('')}</select></label>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    const valor = Math.abs(parseValor(d.valor));
    if (!valor) { alert('Informe o valor.'); return false; }
    const b = bancos.find(c => c.chave === d.banco);
    const l = { id: uid(), tipo: saque ? 'receita' : 'despesa', desc: (saque ? 'Saque' : 'Depósito') + (b ? ' · ' + b.banco : ''), valor, data: d.data, fixo: false, ...DINHEIRO };
    comoTransf(l);
    db.lancamentos.push(l);
    // O movimento do banco (se já chegou) deixa de ser despesa/receita.
    const par = parNoBanco(l, b ? b.chave : '');
    if (par) { comoTransf(par); setTimeout(() => alert(`O ${saque ? 'saque' : 'depósito'} do banco (${par.desc}, ${fmtData(par.data)}) também virou transferência.`), 0); }
    ui.conta = CHAVE_DINHEIRO;
  });
}
function modalContarDinheiro(alelo) {
  const conta = alelo ? ALELO : DINHEIRO, atual = alelo ? saldoAlelo() : saldoDinheiro();
  abrirModal(`<h2>🧮 ${alelo ? 'Conferir o saldo do Alelo' : 'Contar o dinheiro'}</h2>
    <p class="muted" style="margin-top:-6px">${alelo ? 'Veja o saldo no app Meu Alelo e informe aqui.' : 'Conte o dinheiro guardado em casa e informe o total.'} O app cria um ajuste com a diferença (fica fora de receitas e despesas).
      Se a diferença for de gastos que você não anotou, lance os gastos antes.</p>
    <form class="form" data-f="modal">
      <label class="full">${alelo ? 'Saldo no Meu Alelo' : 'Quanto tem agora'} (R$)<input name="valor" type="number" step="0.01" min="0" required></label>
      <p class="muted small full" style="margin:0">No app: ${din(atual)}</p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    const dif = Math.round((parseValor(d.valor) - atual) * 100) / 100;
    if (Math.abs(dif) < 0.005) { setTimeout(() => alert('Bateu certinho! 🎉'), 0); return; }
    const l = { id: uid(), tipo: dif > 0 ? 'receita' : 'despesa', desc: alelo ? 'Ajuste do Alelo (conferência)' : 'Ajuste do dinheiro (contagem)', valor: Math.abs(dif), data: hoje(), fixo: false, ...conta };
    comoTransf(l);
    db.lancamentos.push(l);
    ui.conta = chaveConta(conta);
  });
}
// Recarga prevista no mês que está na tela (ainda não registrada): só aviso, não entra no saldo até registrar.
function proximaRecargaAlelo() {
  const rs = recargasAlelo(), ultima = rs[rs.length - 1];
  if (!ultima || ui.contaTudo || ui.mes < mesAtual() || rs.some(l => l.data.slice(0, 7) === ui.mes)) return '';
  const dia = `${ui.mes}-${String(DIA_ALELO).padStart(2, '0')}`, ja = hoje() >= dia;
  return `<p class="tri-aviso" style="margin:0 0 16px">📅 Recarga prevista: <b>${fmtData(dia)}</b> · ${din(ultima.valor)}. ${ja
    ? 'Já passou do dia: confira no Meu Alelo e registre. <button class="link" data-a="alRecarga">Registrar agora</button>'
    : 'O app lança sozinho no dia, com esse valor; se mudar, é só conferir quando o Início avisar.'}</p>`;
}
// Recarga mensal do Alelo: valor fixo, mas pode mudar com os anos — vem preenchido com o da última recarga.
function modalRecargaAlelo(lanc) {
  lanc = lanc || lembreteAlelo()?.auto;
  const rs = recargasAlelo().filter(l => l !== lanc), ultima = lanc || rs[rs.length - 1];
  const dia15 = `${mesAtual()}-${String(DIA_ALELO).padStart(2, '0')}`;
  abrirModal(`<h2>💳 Recarga do Alelo</h2>
    <p class="muted" style="margin-top:-6px">${lanc ? 'O app já lançou esta recarga com o último valor. Confira no Meu Alelo quanto caiu e corrija se mudou (se não caiu, deixe 0).' : 'Confira no app Meu Alelo quanto caiu e registre aqui.'} Fica só no saldo do Alelo, fora dos totais do mês.</p>
    <form class="form" data-f="modal">
      <label>Valor (R$)<input name="valor" type="number" step="0.01" min="${lanc ? 0 : 0.01}" required value="${ultima ? ultima.valor : ''}"></label>
      <label>Data<input name="data" type="date" required value="${lanc ? lanc.data : hoje() >= dia15 ? dia15 : hoje()}"></label>
      <label>Categoria<span id="rec-cat-caixa">${seletorCat('name="categoria" id="rec-cat"', 'tipo:receita', ultima ? ultima.categoria : TRANSF)}</span></label>
      <label>Subcategoria<span id="rec-sub-caixa">${campoSub('name="subcategoria"', ultima ? ultima.categoria : TRANSF, ultima ? ultima.subcategoria : '', 'rec-sub-dl')}</span></label>
      <p class="muted small full" style="margin:0">${ultima && !lanc ? `Última recarga: ${din(ultima.valor)} em ${fmtData(ultima.data)}. Se o valor mudou, é só trocar. ` : ''}A categoria e a subcategoria escolhidas aqui passam para as próximas recargas automáticas.</p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    const valor = Math.abs(parseValor(d.valor));
    if (!valor && !lanc) { alert('Informe o valor.'); return false; }
    const categoria = String(d.categoria || '').trim() || TRANSF, sub = String(d.subcategoria || '').trim();
    if (!subValida(categoria, sub)) { avisoSub(categoria); return false; }
    const l = lanc || { id: uid(), tipo: 'receita', fixo: false, recarga: true, ...ALELO };
    Object.assign(l, { valor, data: d.data, categoria, desc: lanc && !valor ? 'Recarga Alelo (não caiu)' : 'Recarga Alelo' });
    if (lanc) l.conferida = true;
    if (sub) l.subcategoria = sub; else delete l.subcategoria;
    if (!lanc) db.lancamentos.push(l);
    ui.conta = CHAVE_ALELO;
  });
  // Trocar a categoria troca a lista de subcategorias.
  $('#modal-body form').addEventListener('change', e => { if (e.target.id === 'rec-cat') $('#rec-sub-caixa').innerHTML = campoSub('name="subcategoria"', e.target.value, '', 'rec-sub-dl'); });
}
// Lembrete no Telegram todo dia 15 (tarefa do Calendário, só lembrete); abre a janela para conferir antes de salvar.
function lembreteAleloTarefa() {
  const ja = (db.tarefas || []).find(t => t.alelo);
  if (ja) return alert('O lembrete do Alelo já está na Agenda.');
  let data = `${mesAtual()}-${String(DIA_ALELO).padStart(2, '0')}`;
  if (data < hoje()) data = `${mesDesloc(mesAtual(), 1)}-${String(DIA_ALELO).padStart(2, '0')}`;
  modalTarefa(null, data, { titulo: '💳 Conferir o Alelo e registrar a recarga no app', data, hora: '09:00', repete: 'mensal', soLembrete: true, alelo: true });
}

const nomeConta = c => c.meio === 'beneficio' ? 'Alelo' : c.meio === 'dinheiro' ? 'Dinheiro em casa' : c.banco ? `${c.banco} ${c.meio === 'credito' ? 'cartão' : c.meio === 'debito' ? 'conta' : ''}`.trim() + (c.titular ? ' · ' + c.titular : '') : 'Lançados à mão';

function vContas() {
  agendarAlelo();
  const volta = `<button class="btn mini voltar" data-a="aba" data-v="financas">${IC.voltar} Finanças</button>`;
  const contas = contasDisponiveis();
  if (!contas.some(x => x.chave === CHAVE_DINHEIRO)) contas.push({ chave: CHAVE_DINHEIRO, ...DINHEIRO, n: 0 });
  if (!contas.some(x => x.chave === CHAVE_ALELO)) contas.push({ chave: CHAVE_ALELO, ...ALELO, n: 0 });
  if (!contas.length) return `<div class="topo"><div>${volta}<h1 style="margin-top:10px">Conta corrente</h1></div></div>
    <div class="card vazio">${panda('preguica')}Nenhum lançamento ainda. Importe um extrato para ver a conta aqui.</div>`;
  const c = contas.find(x => x.chave === ui.conta) || contas[0];
  // Ordem do extrato do banco: por data; no mesmo dia, entradas antes das saídas.
  const movs = db.lancamentos.filter(l => chaveConta(l) === c.chave)
    .sort((a, b) => a.data.localeCompare(b.data)
      || (a.lote && a.lote === b.lote && typeof a.seq === 'number' && typeof b.seq === 'number' ? a.seq - b.seq : 0)
      || (a.tipo === b.tipo ? 0 : a.tipo === 'receita' ? -1 : 1));
  let calc = 0;
  const lista = movs.map(l => { calc += l.tipo === 'receita' ? l.valor : -l.valor; return { l, calc }; });
  // Saldo real: o app soma os lançamentos a partir de zero; quando o banco informa um saldo (saldo depois do
  // movimento no Bradesco, saldo final do extrato no Inter), ele vira a referência e o resto se ajusta a ele.
  const refs = [];
  lista.forEach(x => { if (typeof x.l.saldoBanco === 'number') refs.push({ data: x.l.data, real: x.l.saldoBanco, calc: x.calc, tipo: 'mov' }); });
  const finais = new Map();
  movs.forEach(l => { if (typeof l.loteSaldo === 'number' && l.loteSaldoData) finais.set(l.loteSaldoData + '|' + l.loteSaldo, { data: l.loteSaldoData, real: l.loteSaldo }); });
  finais.forEach(f => {
    const ate = lista.filter(x => x.l.data <= f.data);
    refs.push({ data: f.data, real: f.real, calc: ate.length ? ate[ate.length - 1].calc : 0, tipo: 'final' });
  });
  refs.sort((a, b) => a.data.localeCompare(b.data) || (a.tipo === 'final') - (b.tipo === 'final'));
  const ref = refs[refs.length - 1], ajuste = ref ? ref.real - ref.calc : 0;
  const comSaldo = lista.map(x => {
    const saldo = x.calc + ajuste;
    const confere = typeof x.l.saldoBanco === 'number' ? Math.abs(x.l.saldoBanco - saldo) < 0.01 : null;
    return { l: x.l, saldo, confere };
  });
  const info = movs.slice().reverse().find(l => l.loteAgencia || l.loteConta);
  const tudo = !!ui.contaTudo;
  const noPeriodo = comSaldo.filter(x => tudo || x.l.data.startsWith(ui.mes));
  const antes = tudo ? [] : comSaldo.filter(x => x.l.data < ui.mes + '-01');
  const saldoAnterior = antes.length ? antes[antes.length - 1].saldo : 0;
  const saldoFinal = noPeriodo.length ? noPeriodo[noPeriodo.length - 1].saldo : saldoAnterior;
  const entradas = soma(noPeriodo.filter(x => x.l.tipo === 'receita'), x => x.l.valor);
  const saidas = soma(noPeriodo.filter(x => x.l.tipo === 'despesa'), x => x.l.valor);
  const dias = [];
  noPeriodo.slice().reverse().forEach(x => { const d = dias[dias.length - 1]; if (d && d.data === x.l.data) d.itens.push(x); else dias.push({ data: x.l.data, itens: [x] }); });
  const [ano, mes] = ui.mes.split('-');
  const linha = ({ l, saldo, confere }) => `<div class="mov" data-a="editarLanc" data-v="${l.id}" role="button" tabindex="0" title="Editar">
      <span class="mov-ic ${tipoMov(l.tipo)}">${iconeCat(l.categoria, l.tipo)}</span>
      <span class="mov-txt"><strong>${esc(l.desc)}</strong><small>${esc(l.categoria)}${l.hora ? ' · ' + esc(l.hora) : ''}</small>${linhaDetalhes(l)}</span>
      <span class="cc-dir"><span class="mov-val ${ehTransf(l) ? 'transf' : l.tipo === 'receita' ? 'pos' : ''}">${l.tipo === 'receita' ? '+' : '−'} ${din(l.valor)}</span>
        ${c.meio === 'credito' ? '' : `<small class="cc-saldo ${saldo < 0 ? 'neg' : ''}">saldo ${din(saldo)}${confere === true ? ' <span title="Igual ao saldo informado pelo banco">✓</span>' : ''}</small>`}
        ${confere === false ? `<small class="cc-difere" title="O banco informou outro saldo: pode faltar algum lançamento antes deste">⚠️ banco: ${din(l.saldoBanco)}</small>` : ''}</span>
    </div>`;
  return `
    <div class="topo">
      <div>${volta}<h1 style="margin-top:10px">Conta corrente</h1>
        <p class="sub" style="margin:0">Cada movimentação da conta, com o saldo depois de cada uma.</p></div>
      <div class="mes-nav">
        ${tudo ? '' : `<button data-a="mes" data-v="-1" aria-label="Mês anterior">${IC.voltar}</button>`}
        <span class="mes-rot">${tudo ? 'Todo o período' : `${NOMES_MES[+mes - 1]} <small>${ano}</small>`}</span>
        ${tudo ? '' : `<button data-a="mes" data-v="1" aria-label="Próximo mês">${IC.seta}</button>`}
      </div>
    </div>
    <div class="acoes rolavel cc-contas" style="margin-bottom:16px">
      ${contas.map(x => `<button class="btn ${x.chave === c.chave ? 'pri' : ''}" data-a="conta" data-v="${esc(x.chave)}">${iconeConta(x)} ${esc(nomeConta(x))} <span class="cc-n">${x.n}</span></button>`).join('')}
      <button class="btn" data-a="contaTudo">${tudo ? 'Ver por mês' : 'Ver tudo'}</button>
    </div>
    ${c.chave === CHAVE_DINHEIRO ? `<div class="acoes rolavel" style="margin-bottom:16px">
      <button class="btn pri" data-a="dinGasto">− Gasto em dinheiro</button><button class="btn" data-a="dinSaque" data-v="saque">🏧 Saque</button>
      <button class="btn" data-a="dinSaque" data-v="deposito">🏦 Depósito</button><button class="btn" data-a="dinContar">🧮 Contar o dinheiro</button></div>` : ''}
    ${c.chave === CHAVE_ALELO ? `<div class="acoes rolavel" style="margin-bottom:8px">
      <button class="btn pri" data-a="alGasto">− Gasto no Alelo</button><button class="btn" data-a="alRecarga">💳 Recarga do mês</button>
      <button class="btn" data-a="alConferir">🧮 Conferir saldo</button>${(db.tarefas || []).some(t => t.alelo) ? '' : '<button class="btn" data-a="alLembrete">🔔 Lembrete todo dia 15</button>'}</div>
      <p class="muted small" style="margin:0 0 16px">O Alelo fica fora das receitas, despesas e do saldo do mês: aqui você acompanha só o saldo do cartão.</p>
      ${proximaRecargaAlelo()}` : ''}
    ${c.meio === 'credito' ? heroCartao(c, noPeriodo, tudo ? 'no total' : 'em ' + NOMES_MES[+mes - 1]) : `    <div class="hero compacto">
      <div class="hero-txt">
        <div class="rot">Saldo ${tudo ? 'atual' : `no fim de ${NOMES_MES[+mes - 1]}`} · ${esc(nomeConta(c))} ${botaoOlho()}</div>
        <div class="saldo-val ${saldoFinal < 0 ? 'neg' : ''}">${din(saldoFinal)}</div>
        <div class="chips">
          ${tudo ? '' : `<span class="chip">Saldo anterior <b>${din(saldoAnterior)}</b></span>`}
          <span class="chip"><i class="seta pos">${IC.receita}</i>Entradas <b>${din(entradas)}</b></span>
          <span class="chip"><i class="seta neg">${IC.despesa}</i>Saídas <b>${din(saidas)}</b></span>
          ${info ? `<span class="chip">🏦 Ag <b>${esc(info.loteAgencia || '—')}</b> · Conta <b>${esc(info.loteConta || '—')}</b></span>` : ''}
          ${ref ? `<span class="chip" title="O saldo segue o valor informado pelo banco">✓ Conferido com o banco em <b>${fmtData(ref.data)}</b></span>` : ''}
        </div>
      </div>
    </div>`}
    <div class="card">
      <div class="topo secao"><h2>Movimentações</h2><span class="muted small">${noPeriodo.length} no período</span></div>
      ${dias.length ? dias.map(d => `
        <div class="dia"><span>${rotuloDia(d.data)}</span><span>${c.meio === 'credito' ? 'no dia ' + din(soma(d.itens.filter(x => !ehTransf(x.l)), x => x.l.tipo === 'despesa' ? x.l.valor : -x.l.valor)) : 'saldo do dia ' + din(d.itens[0].saldo)}</span></div>
        <div class="movs">${d.itens.map(linha).join('')}</div>`).join('')
      : `<div class="vazio">${panda('preguica')}Sem movimentações nesta conta ${tudo ? '' : `em ${nomeMes(ui.mes)}`}.</div>`}
    </div>
    <p class="muted small">${ref ? 'O saldo segue o último saldo informado pelo banco no extrato; ✓ indica que bate com o banco e ⚠️ que o banco informou outro valor (pode faltar algum lançamento antes).' : 'O saldo é calculado com os lançamentos que estão no app, começando em zero no primeiro lançamento desta conta. Importe um extrato com saldo para conferir com o banco.'} Transferências entre contas entram aqui, porque o dinheiro sai ou entra da conta.</p>`;
}

const acoesContas = {
  conta: v => { ui.conta = v; },
  contaTudo: () => { ui.contaTudo = !ui.contaTudo; },
  dinGasto: () => modalLanc(null, 'despesa', { ...DINHEIRO }),
  dinSaque: v => modalSaque(v),
  dinContar: () => modalContarDinheiro(),
  // Gasto no Alelo já vem com a categoria/subcategoria do último gasto feito nele (dá para trocar).
  alGasto: () => { const u = db.lancamentos.filter(l => ehAlelo(l) && l.tipo === 'despesa' && !l.recarga && l.categoria !== TRANSF).sort((a, b) => a.data.localeCompare(b.data)).pop();
    modalLanc(null, 'despesa', { ...ALELO, ...(u ? { categoria: u.categoria, ...(u.subcategoria ? { subcategoria: u.subcategoria } : {}) } : {}) }); },
  alRecarga: () => modalRecargaAlelo(),
  alConferir: () => modalContarDinheiro(true),
  alLembrete: () => lembreteAleloTarefa(),
  verAlelo: () => { acoes.aba('contas'); ui.conta = CHAVE_ALELO; },
  verDinheiro: () => { acoes.aba('contas'); ui.conta = CHAVE_DINHEIRO; },
};
