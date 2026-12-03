'use strict';
/* =========================================================
   Roteiro e gasto real dos planos (viagens e passeios).
   - p.roteiro: [{ id, data, hora, titulo, detalhe, feito, tarefaId }] — checklist dia a dia, com horário.
     p.diasRoteiro: { 'AAAA-MM-DD': 'viagem de ida' } — nome de cada dia (opcional).
   - "📅 Pôr na Agenda": cada item com hora vira uma tarefa do Calendário (lembrete no Telegram), ligada
     pelo campo t.roteiro = { plano, item }. Marcar feito num lado marca no outro.
   - Gasto real: despesas do período da viagem (p.dataAlvo → p.dataFim, ou as datas do roteiro), menos as
     marcadas como fora (p.gastoFora), mais as de outras datas incluídas à mão (p.gastoMais — ex.: ingresso
     comprado antes). Compara com o previsto dos custos.
   Carregado antes do app.js: só usa coisas dele quando as funções são chamadas.
   ========================================================= */

const DIA_SEM_LONGO = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ordemRoteiro = (a, b) => (a.data || '').localeCompare(b.data || '') || (a.hora || '99').localeCompare(b.hora || '99');
const temRoteiro = p => (p.roteiro || []).length > 0;
const mostraRoteiro = p => p.tipo === 'viagem' || temRoteiro(p);
const itemRoteiro = (p, id) => (p.roteiro || []).find(r => r.id === id);
const tituloDia = iso => `${DIA_SEM_LONGO[new Date(iso + 'T12:00:00').getDay()]}, ${fmtData(iso).slice(0, 5)}`;

// Período da viagem: ida (data alvo) até a volta (data final); sem as datas, usa as do roteiro.
function periodoPlano(p) {
  const datas = (p.roteiro || []).map(r => r.data).filter(Boolean).sort();
  const ini = p.dataAlvo || datas[0] || '';
  let fim = p.dataFim || datas[datas.length - 1] || '';
  if (!ini || !fim) return null;
  if (fim < ini) fim = ini;
  return { ini, fim };
}

/* ---------- gasto real ---------- */
function gastoReal(p) {
  const per = periodoPlano(p); if (!per) return null;
  const fora = new Set(p.gastoFora || []), mais = new Set(p.gastoMais || []);
  const ehGasto = l => l.tipo === 'despesa' && contaNoSaldo(l);
  const noPeriodo = db.lancamentos.filter(l => ehGasto(l) && l.data >= per.ini && l.data <= per.fim);
  const extras = db.lancamentos.filter(l => mais.has(l.id) && ehGasto(l) && !(l.data >= per.ini && l.data <= per.fim));
  const lancs = noPeriodo.filter(l => !fora.has(l.id)).concat(extras).sort((a, b) => a.data.localeCompare(b.data));
  const porCat = {}, porDia = {};
  lancs.forEach(l => { porCat[l.categoria] = (porCat[l.categoria] || 0) + l.valor; porDia[l.data] = (porDia[l.data] || 0) + l.valor; });
  return { ...per, lancs, noPeriodo, extras, total: soma(lancs, l => l.valor), porCat, porDia };
}

function cartaoGastoReal(p) {
  const g = gastoReal(p);
  if (!g) return mostraRoteiro(p) ? `<div class="card"><h2>💸 Gasto real</h2>
    <p class="muted small" style="margin:0">Coloque a data de ida (data alvo) e a de volta em <b>Editar</b>, ou monte o roteiro: o app soma sozinho o que vocês gastarem nesses dias.</p></div>` : '';
  const prev = previsto(p), dif = prev - g.total, comecou = hoje() >= g.ini;
  const pct = prev ? Math.min(100, g.total / prev * 100) : 0;
  const cats = Object.entries(g.porCat).sort((a, b) => b[1] - a[1]);
  return `<div class="card gasto-plano">
    <div class="topo secao"><h2>💸 Gasto real</h2><button class="link" data-a="gpVer" data-v="${p.id}">Ver lançamentos ${IC.seta}</button></div>
    <p class="muted small" style="margin:-4px 0 10px">De ${fmtData(g.ini)} a ${fmtData(g.fim)}${g.extras.length ? ` + ${g.extras.length} de outras datas` : ''} · conta e cartão, sem transferências</p>
    <div class="gp-nums">
      <div><div class="rot">Previsto</div><div class="val">${din(prev)}</div></div>
      <div><div class="rot">Gastou</div><div class="val">${din(g.total)}</div></div>
      <div><div class="rot">${dif >= 0 ? 'Sobra' : 'Passou'}</div><div class="val ${dif >= 0 ? 'pos' : 'neg'}">${din(Math.abs(dif))}</div></div>
    </div>
    ${prev ? `<div class="barra ${g.total > prev ? 'estourou' : ''}" style="height:10px;margin-top:10px"><i style="width:${pct}%"></i></div>` : ''}
    ${cats.length ? `<div class="gp-cats">${cats.slice(0, 6).map(([c, v]) => `<span class="arr-chip">${iconeCat(c, 'despesa')} ${esc(c)} · ${din(v)}</span>`).join('')}</div>`
      : `<p class="muted small" style="margin:10px 0 0">${comecou ? 'Nenhum gasto nesses dias ainda.' : 'Quando a viagem começar, os gastos desses dias aparecem aqui sozinhos (os do banco e os que vocês lançarem).'}</p>`}
  </div>`;
}

function modalGastoPlano(p, busca = '') {
  const g = gastoReal(p); if (!g) return;
  const fora = new Set(p.gastoFora || []);
  const linha = (l, marcado, dc) => `<label class="gp-l"><input type="checkbox" data-c="${dc}" data-p="${p.id}" data-v="${l.id}" ${marcado ? 'checked' : ''}>
    <span class="gp-ic">${iconeCat(l.categoria, 'despesa')}</span><span class="gp-t"><b>${esc(l.desc)}</b><small>${fmtData(l.data).slice(0, 5)} · ${esc(nomeCatSub(l))}</small></span>
    <span class="gp-v">${din(l.valor)}</span></label>`;
  abrirModal(`
    <h2>💸 Gasto real · ${esc(p.nome)}</h2>
    <p class="muted small">Total: <b>${din(g.total)}</b>. Desmarque o que não foi da viagem (ex.: uma conta de casa que caiu nesses dias).</p>
    <h3 class="arr-h3">Nos dias da viagem (${fmtData(g.ini).slice(0, 5)} a ${fmtData(g.fim).slice(0, 5)})</h3>
    <div class="gp-lista">${g.noPeriodo.length ? g.noPeriodo.map(l => linha(l, !fora.has(l.id), 'gpFora')).join('') : '<p class="muted small">Nenhuma despesa nesses dias.</p>'}</div>
    <h3 class="arr-h3">De outras datas</h3>
    <p class="muted small" style="margin:0 0 6px">Ingresso, hospedagem ou reserva pagos antes? Procure e inclua.</p>
    <div class="gp-lista">${g.extras.map(l => linha(l, true, 'gpMais')).join('')}</div>
    <input id="gp-busca" type="search" placeholder="Buscar lançamento (nome, valor…)" value="${esc(busca)}" autocomplete="off">
    <div class="gp-lista" id="gp-res">${resultadosGasto(p, busca)}</div>
    <div class="modal-acoes"><button type="button" class="btn pri" data-a="fecharModal">Pronto</button></div>`);
  const b = $('#gp-busca'); if (busca && b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
  else $('#modal-body .modal-x')?.focus();
}
function resultadosGasto(p, termo) {
  termo = String(termo || '').trim(); if (termo.length < 2) return '';
  const g = gastoReal(p), ja = new Set(g.lancs.map(l => l.id).concat(g.noPeriodo.map(l => l.id)));
  const achados = db.lancamentos.filter(l => l.tipo === 'despesa' && contaNoSaldo(l) && !ja.has(l.id) && casaBusca(l, termo))
    .sort((a, b) => b.data.localeCompare(a.data)).slice(0, 15);
  return achados.length ? achados.map(l => `<label class="gp-l"><input type="checkbox" data-c="gpMais" data-p="${p.id}" data-v="${l.id}">
    <span class="gp-ic">${iconeCat(l.categoria, 'despesa')}</span><span class="gp-t"><b>${esc(l.desc)}</b><small>${fmtData(l.data)} · ${esc(nomeCatSub(l))}</small></span>
    <span class="gp-v">${din(l.valor)}</span></label>`).join('') : '<p class="muted small">Nada encontrado.</p>';
}
let tempoGp;
document.addEventListener('input', e => {
  if (e.target.id !== 'gp-busca') return;
  clearTimeout(tempoGp);
  tempoGp = setTimeout(() => { const p = db.planos.find(x => x.id === ui.plano), r = $('#gp-res'); if (p && r) r.innerHTML = resultadosGasto(p, e.target.value); }, 250);
});

/* ---------- roteiro ---------- */
function cartaoRoteiro(p) {
  if (!mostraRoteiro(p)) return '';
  const itens = (p.roteiro || []).slice().sort(ordemRoteiro);
  const hj = hoje(), g = itens.length ? gastoReal(p) : null;
  const dias = [];
  itens.forEach(r => { const d = dias[dias.length - 1]; if (d && d.data === r.data) d.itens.push(r); else dias.push({ data: r.data, itens: [r] }); });
  // "Próximo": durante a viagem, o primeiro item de hoje que ainda não foi feito.
  const prox = itens.find(r => r.data === hj && !r.feito);
  const feitos = itens.filter(r => r.feito).length;
  const semAgenda = itens.filter(r => r.hora && !(r.tarefaId && tarefa(r.tarefaId))).length;
  return `<div class="card roteiro">
    <div class="topo secao"><h2>🗺️ Roteiro</h2>${itens.length ? `<span class="muted small">${feitos}/${itens.length} feitos</span>` : ''}</div>
    ${itens.length ? '' : '<p class="muted small" style="margin:0 0 10px">Monte a programação dia a dia, com horário, e vá marcando durante a viagem. Também dá para colar o roteiro pronto em "📋 Colar plano".</p>'}
    ${dias.map(d => {
      const ok = d.itens.filter(r => r.feito).length, tudo = ok === d.itens.length, gasto = g?.porDia[d.data];
      return `<details class="rot-dia ${d.data === hj ? 'hoje' : ''}" ${tudo && d.data < hj ? '' : 'open'}>
        <summary><span class="rot-dia-t"><b>${d.data ? tituloDia(d.data) : 'Sem data'}</b>${p.diasRoteiro?.[d.data] ? ` · ${esc(p.diasRoteiro[d.data])}` : ''}${d.data === hj ? ' <span class="selo-hoje">hoje</span>' : ''}</span>
          <span class="muted small">${gasto ? din(gasto) + ' · ' : ''}${ok}/${d.itens.length}</span></summary>
        ${d.itens.map(r => `<div class="rot-item ${r.feito ? 'feita' : ''} ${prox && prox.id === r.id ? 'prox' : ''}">
          <input type="checkbox" ${r.feito ? 'checked' : ''} data-c="rotFeito" data-p="${p.id}" data-i="${r.id}" aria-label="Feito">
          <span class="rot-hora">${esc(r.hora || '—')}</span>
          <button type="button" class="rot-txt" data-a="rotEditar" data-p="${p.id}" data-v="${r.id}"><b>${esc(r.titulo)}</b>${prox && prox.id === r.id ? ' <span class="selo-hoje">próximo</span>' : ''}${r.tarefaId && tarefa(r.tarefaId) ? ' <span title="Está na Agenda">📅</span>' : ''}
            ${r.detalhe ? `<small>${esc(r.detalhe)}</small>` : ''}</button></div>`).join('')}
        <div class="rot-dia-acoes"><button class="link" data-a="rotNovo" data-p="${p.id}" data-v="${d.data}">＋ Item neste dia</button><button class="link" data-a="rotNomeDia" data-p="${p.id}" data-v="${d.data}">✏️ Nome do dia</button></div>
      </details>`; }).join('')}
    <div class="rot-acoes"><button class="btn" data-a="rotNovo" data-p="${p.id}" data-v="">＋ Item no roteiro</button>
      ${semAgenda ? `<button class="btn" data-a="rotAgenda" data-v="${p.id}">📅 Pôr na Agenda (${semAgenda})</button>` : ''}
      ${feitos ? `<button class="link" data-a="rotDesmarcar" data-v="${p.id}">Desmarcar tudo</button>` : ''}</div>
  </div>`;
}

function modalRoteiro(p, r, dataInicial) {
  const novo = !r;
  const ultimo = (p.roteiro || []).slice().sort(ordemRoteiro).pop();
  r = r || { data: dataInicial || ultimo?.data || p.dataAlvo || hoje(), hora: '', titulo: '', detalhe: '' };
  abrirModal(`
    <h2>${novo ? 'Novo item do roteiro' : 'Editar item do roteiro'}</h2>
    <form class="form" data-f="modal">
      <label>Dia<input name="data" type="date" required value="${esc(r.data || '')}"></label>
      <label>Hora (opcional)<input name="hora" type="time" value="${esc(r.hora || '')}"></label>
      <label class="full">O quê<input name="titulo" required value="${esc(r.titulo)}" placeholder="Ex.: Subida de bondinho, Check-in no Airbnb"></label>
      <label class="full">Detalhes<textarea name="detalhe" rows="3" placeholder="Endereço, dicas, o que levar…">${esc(r.detalhe || '')}</textarea></label>
      ${r.tarefaId && tarefa(r.tarefaId) ? '<p class="muted small full" style="margin:0">📅 Está na Agenda: o compromisso muda junto.</p>' : ''}
      <div class="modal-acoes full">
        ${novo ? '' : `<button type="button" class="btn perigo" data-a="rotApagar" data-p="${p.id}" data-v="${r.id}" style="margin-right:auto">Excluir</button>`}
        <button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    const dados = { data: d.data, hora: d.hora || '', titulo: String(d.titulo || '').trim(), detalhe: String(d.detalhe || '').trim() };
    if (!dados.titulo || !dados.data) { alert('Coloque o dia e o que vai ser feito.'); return false; }
    p.roteiro = p.roteiro || [];
    if (novo) p.roteiro.push({ id: uid(), ...dados, feito: false });
    else {
      Object.assign(r, dados);
      const t = r.tarefaId && tarefa(r.tarefaId);
      if (t) {
        if (!dados.hora) { db.tarefas = db.tarefas.filter(x => x.id !== t.id); delete r.tarefaId; }   // a Agenda precisa de hora
        else {
          const antes = JSON.stringify([t.titulo, t.data, t.hora]);
          Object.assign(t, { titulo: dados.titulo, data: dados.data, hora: dados.hora, obs: obsDaTarefa(p, r) });
          if (antes !== JSON.stringify([t.titulo, t.data, t.hora])) { const e = eu(); t.vistos = e && (t.para || []).includes(e.id) ? { [e.id]: new Date().toISOString() } : {}; t.alterada = new Date().toISOString(); }
        }
      }
    }
  });
}
const obsDaTarefa = (p, r) => [`🗺️ Roteiro: ${p.nome}`, r.detalhe].filter(Boolean).join('\n');

// Itens do roteiro com hora → tarefas do Calendário (com lembrete no Telegram).
function modalAgendaRoteiro(p) {
  const itens = (p.roteiro || []).filter(r => r.hora && !(r.tarefaId && tarefa(r.tarefaId)) && !r.feito).sort(ordemRoteiro);
  if (!itens.length) return alert('Todos os itens com horário já estão na Agenda.');
  const ps = typeof pessoas === 'function' ? pessoas() : [];
  abrirModal(`
    <h2>📅 Pôr o roteiro na Agenda</h2>
    <form class="form" data-f="modal" id="rot-ag">
      <p class="muted small full" style="margin:0">Cada item escolhido vira um compromisso no Calendário, com lembrete na hora no Telegram. Marcar como feito num lugar marca no outro.</p>
      <div class="full rot-ag-lista">${itens.map(r => `<label class="gp-l"><input type="checkbox" name="it" value="${r.id}" checked>
        <span class="gp-t"><b>${esc(r.titulo)}</b><small>${tituloDia(r.data)} · ${esc(r.hora)}</small></span></label>`).join('')}</div>
      <div class="full"><span class="rotulo">Para quem</span>
        ${ps.length ? `<div class="cal-para">${ps.map(x => `<label class="escolha"><input type="checkbox" name="para" value="${esc(x.id)}" checked><span><b>${esc(x.nome)}</b></span></label>`).join('')}</div>`
          : '<p class="muted small" style="margin:4px 0 0">Sem pessoas cadastradas: os compromissos aparecem no Calendário, mas sem aviso no Telegram.</p>'}</div>
      <label class="full cal-check"><input type="checkbox" name="soLembrete" checked><span>🔔 <b>Só lembrete</b>: o Telegram avisa na hora e não cobra depois se ninguém marcar como feito</span></label>
      <p class="muted small full" style="margin:0">O Telegram também manda um aviso de "tarefa nova" para quem não criou — um por compromisso.</p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Agora não</button><button class="btn pri">Criar compromissos</button></div>
    </form>`, d => {
    const f = $('#rot-ag'), marcados = n => [...f.querySelectorAll(`input[name=${n}]:checked`)].map(x => x.value);
    const ids = new Set(marcados('it')); if (!ids.size) { alert('Escolha pelo menos um item.'); return false; }
    const para = marcados('para'), e = eu(), agora = new Date().toISOString();
    db.tarefas = db.tarefas || [];
    itens.filter(r => ids.has(r.id)).forEach(r => {
      const vistos = {}; if (e && para.includes(e.id)) vistos[e.id] = agora;
      const t = { id: 'tf-' + uid(), titulo: r.titulo, data: r.data, hora: r.hora, horaFim: '', mais: [], repete: 'nao', dias: [], ate: '',
        soLembrete: !!d.soLembrete, para, obs: obsDaTarefa(p, r), vistos, feito: false, feitos: {}, criadoPor: e ? e.id : '', criadoEm: agora,
        roteiro: { plano: p.id, item: r.id } };
      db.tarefas.push(t); r.tarefaId = t.id;
    });
    reagir('feliz', 'Roteiro na agenda! 🗺️📅');
  });
}

// Marcou a tarefa no Calendário: marca o item do roteiro também.
function roteiroDaTarefa(t) {
  if (!t || !t.roteiro) return;
  const p = db.planos.find(x => x.id === t.roteiro.plano), r = p && itemRoteiro(p, t.roteiro.item);
  if (r) r.feito = !!t.feito;
}

function mudouRoteiro(el) {
  const c = el.dataset.c;
  if (c !== 'rotFeito' && c !== 'gpFora' && c !== 'gpMais') return false;
  const p = db.planos.find(x => x.id === el.dataset.p); if (!p) return true;
  if (c === 'rotFeito') {
    const r = itemRoteiro(p, el.dataset.i); if (!r) return true;
    r.feito = el.checked;
    const t = r.tarefaId && tarefa(r.tarefaId);
    if (t) { t.feito = el.checked; t.feitoEm = el.checked ? new Date().toISOString() : ''; const e = eu(); t.feitoPor = el.checked && e ? e.id : ''; }
    if (el.checked && (p.roteiro || []).every(x => x.feito)) reagir('feliz', 'Roteiro completo! Que passeio! 🎉🐼');
    else if (el.checked) reagir('feliz', 'Feito! ✅', 'Partiu o próximo! 🛵');
    return true;
  }
  const v = el.dataset.v, campo = c === 'gpFora' ? 'gastoFora' : 'gastoMais';
  const lista = (p[campo] || []).filter(x => x !== v);
  // gpFora: marcado = conta na viagem (fica fora da lista); gpMais: marcado = incluir.
  if ((c === 'gpFora') !== el.checked) lista.push(v);
  p[campo] = lista;
  salvar(); render();
  const y = modal.open ? $('#modal-body').parentElement.scrollTop : 0;
  modalGastoPlano(p, $('#gp-busca')?.value || '');
  $('#modal-body').parentElement.scrollTop = y;
  return 'feito';
}

// Início: durante a viagem, o próximo item do roteiro de hoje.
function linhasRoteiroHoje() {
  const hj = hoje();
  return db.planos.map(p => {
    const hojeIt = (p.roteiro || []).filter(r => r.data === hj).sort(ordemRoteiro);
    if (!hojeIt.length) return null;
    const prox = hojeIt.find(r => !r.feito), ok = hojeIt.filter(r => r.feito).length;
    return { p, titulo: prox ? `${prox.hora ? prox.hora + ' · ' : ''}${prox.titulo}` : 'Roteiro de hoje concluído 🎉', sub: `🗺️ ${p.nome} · ${ok}/${hojeIt.length} de hoje` };
  }).filter(Boolean);
}

/* ---------- colar roteiro pronto ----------
   Aceita a lista "plana" [{ data, hora, titulo, detalhe }] ou por dia [{ data, titulo, itens: [{ hora, titulo, detalhe }] }]. */
function lerRoteiroColado(lista) {
  const data = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '';
  const hora = h => { const m = String(h || '').match(/(\d{1,2})[:h](\d{2})?/); return m ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : ''; };
  const roteiro = [], dias = {};
  const add = (x, dia) => {
    const titulo = String(x.titulo || x.oque || x.desc || '').trim(); if (!titulo) return;
    const d = data(x.data) || dia; if (!d) return;
    roteiro.push({ id: uid(), data: d, hora: hora(x.hora), titulo, detalhe: String(x.detalhe || x.detalhes || x.obs || '').trim(), feito: !!x.feito });
  };
  (Array.isArray(lista) ? lista : []).forEach(x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x.itens)) { const d = data(x.data); if (!d) return; if (String(x.titulo || '').trim()) dias[d] = String(x.titulo).trim(); x.itens.forEach(i => i && add(i, d)); }
    else add(x, '');
  });
  return { roteiro, dias };
}

const acoesRoteiro = {
  rotNovo: (v, el) => { const p = plano(el.dataset.p); if (p) modalRoteiro(p, null, v); },
  rotEditar: (v, el) => { const p = plano(el.dataset.p), r = p && itemRoteiro(p, v); if (r) modalRoteiro(p, r); },
  rotApagar: (v, el) => {
    const p = plano(el.dataset.p), r = p && itemRoteiro(p, v); if (!r) return;
    const t = r.tarefaId && tarefa(r.tarefaId);
    if (!confirm(`Excluir "${r.titulo}" do roteiro?${t ? '\n\nO compromisso na Agenda também sai.' : ''}`)) return;
    p.roteiro = p.roteiro.filter(x => x.id !== v);
    if (t) db.tarefas = db.tarefas.filter(x => x.id !== t.id);
    fecharModal();
  },
  rotNomeDia: (v, el) => {
    const p = plano(el.dataset.p); if (!p) return;
    const n = prompt(`Nome do dia ${tituloDia(v)} (ex.: viagem de ida, praias e volta):`, p.diasRoteiro?.[v] || ''); if (n === null) return;
    p.diasRoteiro = { ...(p.diasRoteiro || {}) };
    if (n.trim()) p.diasRoteiro[v] = n.trim(); else delete p.diasRoteiro[v];
  },
  rotAgenda: v => { const p = plano(v); if (p) modalAgendaRoteiro(p); },
  rotDesmarcar: v => {
    const p = plano(v); if (!p || !confirm('Desmarcar todos os itens do roteiro?')) return;
    (p.roteiro || []).forEach(r => { r.feito = false; const t = r.tarefaId && tarefa(r.tarefaId); if (t) { t.feito = false; t.feitoEm = ''; t.feitoPor = ''; } });
  },
  gpVer: v => { const p = plano(v); if (p) modalGastoPlano(p); },
};
