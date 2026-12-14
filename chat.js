/* ---------- 💬 Chat do Início (Google Gemini pela ponte, acao "ia") ----------
   Registra ("gastei 45 no mercado", "dentista sexta 14h") e responde perguntas sobre o dinheiro.
   Para responder, manda junto um RESUMO dos números (totais por mês/categoria, maiores gastos, próximos compromissos,
   planos, bancos) — não o extrato inteiro. Registros viram propostas com "Salvar" / "Editar" (abre a janela de sempre,
   preenchida); nada é gravado sem o toque do usuário. Conversa guardada só neste aparelho ("apg-chat", últimas 40). */

const Chat = { msgs: [], pensando: false, arquivo: null, nomeArquivo: '' };
try { Chat.msgs = JSON.parse(localStorage.getItem('apg-chat')) || []; } catch (e) { Chat.msgs = []; }
function gravarChat() {
  Chat.msgs = Chat.msgs.slice(-40);
  if (!App.saindo) try { localStorage.setItem('apg-chat', JSON.stringify(Chat.msgs)); } catch (e) { /* sem armazenamento */ }
}

const SUGESTOES_CHAT = ['Quanto gastei este mês?', 'Gastei 45 no mercado hoje', 'Onde estou gastando mais?', 'Dentista sexta às 14h'];

function cartaoChat() {
  Chat.tk = false;
  if (!iaPronta()) return '';
  const fala = window.SpeechRecognition || window.webkitSpeechRecognition;
  return `<section class="card chat" aria-label="Conversa com o panda">
    <div class="chat-topo"><h2>💬 Converse comigo</h2>${botaoLimpar('link chat-limpar')}</div>
    <div class="chat-msgs" id="chat-msgs">${htmlMsgs()}</div>
    ${htmlAnexo()}
    <form class="chat-form" id="chat-form" autocomplete="off">
      ${fala ? '<button type="button" class="chat-ic" data-chat="falar" title="Falar" aria-label="Falar">🎤</button>' : ''}
      <button type="button" class="chat-ic" data-chat="arquivo" title="Foto ou PDF" aria-label="Anexar foto ou PDF">📎</button>
      <input type="file" accept="image/*,application/pdf" hidden>
      <input name="texto" placeholder="${placeholderChat()}" enterkeyhint="send" aria-label="Mensagem">
      <button class="chat-enviar" aria-label="Enviar" ${Chat.pensando ? 'disabled' : ''}>➤</button>
    </form>
    <p class="chat-nota">Dá para colar um print (Ctrl+V) ou arrastar a imagem aqui. Respostas pela IA do Google (Gemini), com um resumo dos seus números. Confira antes de salvar.</p>
  </section>`;
}

/* ---------- Início no celular: só a conversa ----------
   Tela cheia: panda no meio com a saudação e o destaque do dia; caixa de mensagem embaixo; "✨ Destaques" no topo abre os
   compromissos em cartões (um por vez, deslizando) e o saldo do mês. */
const celular = () => window.matchMedia('(max-width: 760px)').matches;
try { window.matchMedia('(max-width: 760px)').addEventListener('change', () => { if (ui.aba === 'inicio') renderSeguro(); }); } catch (e) { /* navegador antigo */ }
const saudacao = () => { const h = new Date().getHours(); return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
function destaques() {
  const l = lancMes(mesAtual()).filter(contaNoSaldo);
  const rec = soma(l.filter(x => x.tipo === 'receita'), x => x.valor), des = soma(l.filter(x => x.tipo === 'despesa'), x => x.valor);
  return [{ ic: '💰', rotulo: 'Saldo de ' + NOMES_MES[+mesAtual().slice(5) - 1], titulo: din(rec - des), sub: `Receitas ${din(rec)} · Despesas ${din(des)}${db.lancamentos.length ? ' · fim do mês ' + din(previsaoMes().previsto) : ''}`,
    acao: 'aba', v: 'financas', botao: 'Ver extrato', saldo: true }]
    .concat(compromissos().map(c => ({ ...c, rotulo: c.cls === 'alerta' ? 'Precisa de você' : 'Próximo', botao: 'Ver' })));
}
function vInicioChat() {
  Chat.tk = true;
  const nome = esc(App.usuario?.nome?.split(' ')[0] || 'Gustavo'), ds = destaques(), comps = ds.length - 1;
  const fala = window.SpeechRecognition || window.webkitSpeechRecognition;
  return `<section class="tk" aria-label="Conversa com o panda">
    <div class="tk-topo">
      <span class="tk-esq">${botaoLimpar('tk-limpar')}<button type="button" class="tk-redondo" data-a="novoGasto" aria-label="Novo lançamento" title="Lançar gasto ou receita">＋</button></span>
      <button class="tk-dest ${comps ? 'tem' : ''}" data-a="tkDestaques"><i class="tk-anel"></i>Destaques${comps ? `<b>${comps}</b>` : ''}</button>
    </div>
    <div class="tk-meio" id="chat-msgs">${htmlMsgs()}</div>
    <form class="tk-form" id="chat-form" autocomplete="off">
      ${htmlAnexo()}
      <input name="texto" placeholder="${placeholderChat()}" enterkeyhint="send" aria-label="Mensagem">
      <div class="tk-form-baixo">
        <button type="button" class="tk-ic" data-chat="arquivo" title="Foto ou PDF" aria-label="Anexar foto ou PDF">＋</button>
        <input type="file" accept="image/*,application/pdf" hidden>
        <span class="tk-espaco"></span>
        ${fala ? '<button type="button" class="tk-ic" data-chat="falar" title="Falar" aria-label="Falar">🎤</button>' : ''}
        <button class="chat-enviar tk-enviar" aria-label="Enviar" ${Chat.pensando ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
      </div>
    </form>
    ${ui.tkDest ? htmlDestaques(ds) : ''}
  </section>`;
}
function htmlDestaques(ds) {
  return `<div class="tk-ov" role="dialog" aria-label="Destaques">
    <div class="tk-ov-topo"><span class="muted small">${ds.length} destaque${ds.length > 1 ? 's' : ''} · deslize para o lado</span><button class="tk-redondo" data-a="tkFechar" aria-label="Fechar">✕</button></div>
    <div class="tk-cartoes">${ds.map((d, i) => `<article class="tk-cartao ${d.cls || ''}">
      <span class="tk-cartao-panda">${panda('fofo')}</span>
      <small class="tk-rot">${esc(d.rotulo)} · ${i + 1} de ${ds.length}</small>
      <h3>${d.titulo}</h3><p>${d.sub}</p>
      <div class="tk-ilus"><span>${d.ic}</span></div>
      <button class="btn mini" data-a="${d.acao}" ${d.v !== undefined ? `data-v="${esc(d.v)}"` : ''} data-tk-sai>${esc(d.botao)}</button>
    </article>`).join('')}</div>
  </div>`;
}
// Saudação no lugar da conversa vazia.
function tkVazio() {
  const nome = esc(App.usuario?.nome?.split(' ')[0] || 'Gustavo'), c = compromissos()[0];
  return `<div class="tk-ola">${Panda.html('tk-panda')}
    <h2>${saudacao()}, ${nome},</h2>
    <p>${c ? `<mark>${c.titulo}</mark><br><small>${c.sub}</small>` : '<mark>por onde</mark> começamos?'}</p>
    <div class="chat-sugs">${SUGESTOES_CHAT.map(s => `<button type="button" class="chip-btn" data-a="chatSugestao" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>
  </div>`;
}

function htmlMsgs() {
  if (!Chat.msgs.length && Chat.tk) return tkVazio();
  if (!Chat.msgs.length) return `<div class="chat-msg ia"><span>🐼 Oi! Me conta o que gastou ou recebeu, marca um compromisso ou pergunta sobre o seu dinheiro.</span></div>
    <div class="chat-sugs">${SUGESTOES_CHAT.map(s => `<button type="button" class="chip-btn" data-a="chatSugestao" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
  return Chat.msgs.map((m, k) => `<div class="chat-msg ${m.de === 'eu' ? 'eu' : 'ia'} ${m.erro ? 'erro' : ''}">
      <span>${m.de === 'eu' ? '' : '🐼 '}${esc(m.texto).replace(/\n/g, '<br>')}${m.anexo ? `<small>📎 ${esc(m.anexo)}</small>` : ''}</span>
      ${m.erro && k === Chat.msgs.length - 1 && Chat.repetir && !Chat.pensando ? '<button class="btn mini chat-repetir" data-a="chatRepetir">🔄 Tentar de novo</button>' : ''}
      ${(m.propostas || []).map((p, j) => htmlProposta(p, k, j)).join('')}
      ${(m.propostas || []).filter(p => p.estado === 'aberta' && p.tipo === 'lancamento' && !p.dados._dup).length > 1 ? `<button class="btn mini pri chat-todos" data-a="chatSalvarTodos" data-v="${k}">Salvar todos (${(m.propostas || []).filter(p => p.estado === 'aberta' && p.tipo === 'lancamento' && !p.dados._dup).length})</button>` : ''}
    </div>`).join('') + (Chat.pensando ? '<div class="chat-msg ia"><span class="chat-pensando">🐼 <i></i><i></i><i></i></span></div>' : '');
}
// Tudo o que o "Salvar" vai gravar na tarefa aparece no cartão (nada escondido).
function detalhesTarefaProposta(d) {
  const nomes = id => (pessoa(id) || {}).nome || '?';
  const para = d.para || (db.pessoas || []).map(x => x.id);
  const rep = { diaria: 'todo dia', semanal: 'toda semana', mensal: 'todo mês' }[d.repete];
  return [fmtData(d.data) || 'sem data', d.hora ? d.hora + (d.horaFim ? '–' + d.horaFim : '') : 'sem hora',
    rep ? '🔁 ' + rep + (d.repete === 'semanal' && (d.dias || []).length ? ' (' + d.dias.map(n => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][n]).filter(Boolean).join(', ') + ')' : '') + (d.ate ? ' até ' + fmtData(d.ate) : '') : '',
    para.length ? '👤 ' + para.map(nomes).join(' e ') : '', d.soLembrete ? '🔔 só lembrete' : '', d.obs ? '📝 ' + d.obs : ''].filter(Boolean);
}
function htmlProposta(p, k, j) {
  const d = p.dados, ref = `${k}|${j}`;
  const corpo = p.tipo === 'compras' ? `<b>🛒 Lista de compras</b><small>${d.itens.map(esc).join(', ')}</small>`
    : p.tipo === 'lancamento'
    ? `<span><b>${d.tipo === 'receita' ? '+' : '−'} ${brl(+d.valor || 0)}</b> · ${esc(d.desc || 'Sem descrição')}</span><small>${esc(nomeCatSub(d))} · ${esc(fmtData(d.data))}${d.meio ? ' · ' + iconeConta(d) + ' ' + esc(nomeConta(d)) : ''}${d.fixo ? ' · 📌 fixo' : ''}${d._dup && p.estado === 'aberta' ? ' · <b class="chat-dup">⚠️ parece já lançado</b>' : ''}</small>`
    : `<b>📅 ${esc(d.titulo)}</b><small>${detalhesTarefaProposta(d).map(esc).join(' · ')}</small>`;
  const estado = p.estado === 'salva' ? '<span class="chat-ok">✓ Salvo</span>' : p.estado === 'descartada' ? '<span class="muted small">Descartado</span>'
    : `<span class="chat-prop-acoes"><button class="btn mini pri" data-a="chatSalvar" data-v="${ref}">Salvar</button><button class="btn mini" data-a="chatEditar" data-v="${ref}">Editar</button><button class="x" data-a="chatDescartar" data-v="${ref}" aria-label="Descartar">✕</button></span>`;
  return `<div class="chat-prop ${p.estado || ''}"><span class="chat-prop-txt">${corpo}</span>${estado}</div>`;
}
// Atualiza só a conversa (sem redesenhar a tela inteira: não perde o que está sendo digitado).
function desenharChat() {
  const caixa = $('#chat-msgs'); if (!caixa) return;
  caixa.innerHTML = htmlMsgs();
  caixa.scrollTop = caixa.scrollHeight;
  const bt = $('#chat-form .chat-enviar'); if (bt) bt.disabled = Chat.pensando;
  document.querySelectorAll('[data-a=chatLimpar]').forEach(b => { b.hidden = !Chat.msgs.length; });
  mostrarAnexo();
}

/* ---------- anexo: 📎/＋, colar (Ctrl+V ou "Colar" no celular) e arrastar ---------- */
const botaoLimpar = cls => `<button type="button" class="${cls}" data-a="chatLimpar" title="Apagar a conversa" ${Chat.msgs.length ? '' : 'hidden'}>🗑️ Limpar</button>`;
const placeholderChat = () => Chat.nomeArquivo ? 'Diga o que fazer com o anexo (ou só envie)' : Chat.tk ? 'Pergunte qualquer coisa ao panda' : 'Escreva, pergunte ou cole um print…';
function htmlAnexo() {
  const a = Chat.arquivo;
  if (!a) return '<div class="chat-anexo" id="chat-anexo" hidden></div>';
  const mini = /^image\//.test(a.tipo) ? `<img src="data:${a.tipo};base64,${a.dados}" alt="">` : '<span class="chat-anexo-pdf">PDF</span>';
  return `<div class="chat-anexo" id="chat-anexo">${mini}<span>${esc(Chat.nomeArquivo)}</span><button type="button" class="x" data-chat-tirar aria-label="Tirar o anexo" title="Tirar o anexo">✕</button></div>`;
}
function mostrarAnexo() {
  const el = $('#chat-anexo'); if (el) el.outerHTML = htmlAnexo();
  const inp = $('#chat-form input[name=texto]'); if (inp) inp.placeholder = placeholderChat();
}
async function anexarChat(a, nome) {
  if (!a) return;
  try {
    Chat.arquivo = await prepararArquivo(a); Chat.nomeArquivo = nome || a.name || 'imagem';
    mostrarAnexo(); $('#chat-form input[name=texto]')?.focus();
  } catch (err) { alert(err.message); }
}
const anexoDoEvento = dt => [...(dt?.files || [])].find(f => /^image\//.test(f.type) || f.type === 'application/pdf')
  || [...(dt?.items || [])].filter(i => i.kind === 'file' && /^image\/|^application\/pdf$/.test(i.type)).map(i => i.getAsFile()).find(Boolean);

/* ---------- resumo dos números (vai junto da pergunta) ---------- */
function resumoParaIA() {
  const n = v => (Math.round(v * 100) / 100).toFixed(2);
  const linhas = [];
  const valem = db.lancamentos.filter(contaNoSaldo);
  const meses = [...Array(6)].map((_, k) => mesDesloc(mesAtual(), -k)).reverse();
  linhas.push('Meses (receitas / despesas / saldo): ' + meses.map(m => {
    const l = valem.filter(x => x.data.startsWith(m)), r = soma(l.filter(x => x.tipo === 'receita'), x => x.valor), d = soma(l.filter(x => x.tipo === 'despesa'), x => x.valor);
    return `${m}: ${n(r)} / ${n(d)} / ${n(r - d)}`;
  }).join('; '));
  [mesAtual(), mesDesloc(mesAtual(), -1), mesDesloc(mesAtual(), -2)].forEach(m => {
    ['despesa', 'receita'].forEach(tipo => {
      const por = Object.create(null);
      valem.filter(x => x.tipo === tipo && x.data.startsWith(m)).forEach(x => { const c = por[x.categoria] = por[x.categoria] || [0, 0]; c[0] += x.valor; c[1]++; });
      const lista = Object.entries(por).sort((a, b) => b[1][0] - a[1][0]);
      if (lista.length) linhas.push(`${tipo === 'despesa' ? 'Despesas' : 'Receitas'} por categoria em ${m}: ` + lista.map(([c, [v, q]]) => `${c} ${n(v)} (${q})`).join(', '));
    });
  });
  // Maiores gastos por estabelecimento nos últimos 3 meses.
  const desde = mesDesloc(mesAtual(), -2) + '-01', lojas = new Map();
  valem.filter(x => x.tipo === 'despesa' && x.data >= desde).forEach(x => {
    const k = chaveMov(x.desc) || x.desc, g = lojas.get(k) || { nome: x.desc, v: 0, q: 0, cat: x.categoria };
    g.v += x.valor; g.q++; lojas.set(k, g);
  });
  const top = [...lojas.values()].sort((a, b) => b.v - a.v).slice(0, 40);
  if (top.length) linhas.push('Onde mais gastou (desde ' + desde + '): ' + top.map(g => `${g.nome} ${n(g.v)} (${g.q}x, ${g.cat})`).join('; '));
  // Categorias principais e essencial/fútil do mês (quando o Gustavo organizou).
  if (listaCategorias().some(c => (c.subs || []).length || c.natureza)) {
    const desp = valem.filter(x => x.tipo === 'despesa' && x.data.startsWith(mesAtual())), g = {}, nat = { essencial: 0, futil: 0 };
    desp.forEach(x => { const k = nomeCatSub(x); g[k] = (g[k] || 0) + x.valor; const nn = naturezaLanc(x); if (nat[nn] !== undefined) nat[nn] += x.valor; });
    linhas.push(`Despesas de ${mesAtual()} por categoria › subcategoria: ` + Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${n(v)}`).join(', ') +
      ` | essencial ${n(nat.essencial)}, fútil ${n(nat.futil)}`);
  }
  const ult = db.lancamentos.slice().sort((a, b) => b.data.localeCompare(a.data)).slice(0, 15);
  if (ult.length) linhas.push('Últimos lançamentos: ' + ult.map(x => `${x.data} ${x.tipo === 'receita' ? '+' : '-'}${n(x.valor)} ${x.desc} [${x.categoria}]`).join('; '));
  const prox = ocorrencias(somaDias(hoje(), 30)).filter(o => o.estado === 'pendente');
  if (prox.length) linhas.push('Contas agendadas (até 30 dias, ainda não confirmadas): ' + prox.slice(0, 20).map(o => `${o.data} ${o.a.desc} ${o.a.tipo === 'receita' ? '+' : '-'}${n(o.a.valor)}`).join('; '));
  if (db.planos.length) linhas.push('Planos (guardado / meta): ' + db.planos.map(p => `${p.nome}: ${n(guardado(p))} / ${n(metaDe(p))}${p.dataAlvo ? ' até ' + p.dataAlvo : ''}`).join('; '));
  if (typeof cacheBancos !== 'undefined' && cacheBancos && cacheBancos.contas?.length) {
    linhas.push('Bancos agora: ' + cacheBancos.contas.map(c => c.tipo === 'CREDIT'
      ? `cartão ${c.nome}: usado ${n(c.saldo || 0)}${c.credito?.limite ? ` de ${n(c.credito.limite)}` : ''}`
      : `${c.nome}: saldo ${n(c.saldo || 0)}`).join('; '));
  }
  const tarefas = ocorrenciasCal(hoje(), somaDias(hoje(), 7)).filter(o => !feitoNo(o.t, o.data)).slice(0, 15);
  if (tarefas.length) linhas.push('Agenda (7 dias): ' + tarefas.map(o => `${o.data} ${o.t.hora || ''} ${o.t.titulo}`).join('; '));
  return linhas.join('\n');
}

function instrucaoChat() {
  return instrucaoIA('auto') + `

VOCÊ É O ASSISTENTE DO APP (um panda simpático), numa conversa. Responda SEMPRE no formato
{"resposta":"texto curto em português, no máximo 4 frases, valores como R$ 1.234,56","lancamentos":[...],"tarefas":[...],"compras":["itens para a lista de compras, ex.: 2 leite"]}
- "coloca leite e pão na lista", "preciso comprar…" = "compras" (não é lançamento).
- Se a mensagem registra algo (gasto, recebimento, compromisso), preencha as listas e, em "resposta", diga em uma frase o que entendeu.
- Se for pergunta, responda em "resposta" usando SÓ os DADOS abaixo; listas vazias. Se os dados não bastarem, diga o que falta.
- Não invente números. Conversa anterior serve só de contexto.

DADOS DO APP (hoje ${hoje()}, valores em R$):
${resumoParaIA()}`.slice(0, 19500);
}

async function enviarChat(texto, repetir) {
  texto = String(texto || '').trim();
  const arquivo = repetir ? repetir.arquivo : Chat.arquivo, anexo = repetir ? repetir.anexo : Chat.nomeArquivo;
  if ((!texto && !arquivo) || Chat.pensando) return;
  // Tentar de novo: tira o aviso de erro e manda a mesma mensagem (com o mesmo anexo), sem repetir a sua fala.
  if (repetir && Chat.msgs[Chat.msgs.length - 1]?.erro) Chat.msgs.pop();
  const hist = repetir ? Chat.msgs.slice(0, -1) : Chat.msgs;
  const anteriores = hist.slice(-6).map(m => `${m.de === 'eu' ? 'Usuário' : 'Assistente'}: ${m.texto}`).join('\n');
  if (!repetir) Chat.msgs.push({ de: 'eu', texto: texto || '(arquivo)', anexo });
  Chat.repetir = null;
  Chat.arquivo = null; Chat.nomeArquivo = '';
  Chat.pensando = true; gravarChat(); desenharChat();
  try {
    const j = await chamarPonte({ acao: 'ia', instrucao: instrucaoChat(), texto: (anteriores ? `Conversa até agora:\n${anteriores}\n\n` : '') + `Mensagem agora: ${texto || 'veja o arquivo'}`, arquivo }, 90000);
    const r = lerRespostaIA(j.resposta);
    const fila = montarFilaIA('auto', null, r);
    Chat.msgs.push({ de: 'ia', texto: String(r.resposta || r.aviso || (fila.length ? 'Confere se está certo:' : 'Não entendi. Pode escrever de outro jeito?')),
      propostas: fila.map(x => ({ tipo: x.tipo, dados: x.dados, estado: 'aberta' }))
        .concat(Array.isArray(r.compras) && r.compras.length ? [{ tipo: 'compras', dados: { itens: r.compras.map(String).filter(Boolean).slice(0, 30) }, estado: 'aberta' }] : []) });
  } catch (e) {
    Chat.repetir = { texto, arquivo, anexo };   // só na memória (o anexo pode ser grande)
    Chat.msgs.push({ de: 'ia', erro: true, texto: /fetch|network|load failed|abort/i.test(e.message) ? 'Sem conexão com a ponte do Google. Tente de novo.' : e.message });
  }
  Chat.pensando = false; gravarChat(); desenharChat();
}

/* ---------- propostas: salvar direto, editar na janela ou descartar ---------- */
function propostaDe(ref) { const [k, j] = String(ref).split('|').map(Number); return Chat.msgs[k]?.propostas?.[j]; }
function salvarProposta(p) {
  const d = p.dados;
  if (p.tipo === 'lancamento') {
    const valor = Math.abs(parseValor(d.valor));
    if (!valor || !String(d.desc || '').trim()) return false;
    if (!subValida(d.categoria || 'Outros', d.subcategoria)) return false;   // sem subcategoria cadastrada: abre a janela para escolher
    db.lancamentos.push({ id: uid(), tipo: d.tipo, desc: String(d.desc).trim(), categoria: d.categoria || 'Outros', ...(d.subcategoria ? { subcategoria: d.subcategoria } : {}), valor, data: d.data || hoje(), fixo: !!d.fixo,
      ...(d.meio === 'beneficio' ? { ...ALELO } : d.meio === 'dinheiro' ? { ...DINHEIRO } : {}), ...(d.recarga && d.meio === 'beneficio' ? { recarga: true } : {}) });
    ui.mes = (d.data || hoje()).slice(0, 7);
    reagir(d.tipo === 'receita' ? 'feliz' : 'triste', d.tipo === 'receita' ? 'Oba! Dinheiro entrando! 💰' : 'Anotado! 📝');
    return true;
  }
  if (p.tipo === 'compras') { adicionarCompras(d.itens.join(', ')); reagir('feliz', 'Anotado na lista! 🛒'); return true; }
  if (!d.data || !d.hora) return false;   // tarefa sem hora: precisa da janela
  const e = eu(), para = d.para || (db.pessoas || []).map(x => x.id);
  const vistos = {}; if (e && para.includes(e.id)) vistos[e.id] = new Date().toISOString();
  db.tarefas = db.tarefas || [];
  db.tarefas.push({ id: 'tf-' + uid(), titulo: d.titulo, data: d.data, hora: d.hora, horaFim: d.horaFim || '', mais: [], repete: d.repete || 'nao',
    dias: d.dias || [], ate: d.ate || '', soLembrete: !!d.soLembrete, para, obs: d.obs || '', vistos, feito: false, feitos: {}, criadoPor: e ? e.id : '', criadoEm: new Date().toISOString() });
  reagir('feliz', 'Marcado na agenda! 📅');
  return true;
}
function editarProposta(p) {
  if (p.tipo === 'compras') { adicionarCompras(p.dados.itens.join(', ')); p.estado = 'salva'; gravarChat(); ui.aba = 'compras'; return; }
  const pre = { ...p.dados, _ia: { n: 1, total: 1, depois: () => { p.estado = 'salva'; gravarChat(); } } };
  if (p.tipo === 'lancamento') modalLanc(null, pre.tipo, pre);
  else modalTarefa(null, pre.data, pre);
}

const acoesChat = {
  chatSugestao: v => { const inp = $('#chat-form input[name=texto]'); if (inp) inp.value = v; enviarChat(v); if (inp) inp.value = ''; return false; },
  chatSalvar: v => {
    const p = propostaDe(v); if (!p || p.estado !== 'aberta') return;
    if (salvarProposta(p)) { p.estado = 'salva'; gravarChat(); } else editarProposta(p);
  },
  chatEditar: v => { const p = propostaDe(v); if (p) editarProposta(p); },
  // Salva de uma vez os lançamentos do extrato lido; os que precisam de subcategoria (ou parecem já lançados) ficam para conferir um a um.
  chatSalvarTodos: v => {
    const m = Chat.msgs[+v]; if (!m) return;
    let ok = 0, ficou = 0;
    (m.propostas || []).forEach(p => { if (p.estado !== 'aberta' || p.tipo !== 'lancamento' || p.dados._dup) return; if (salvarProposta(p)) { p.estado = 'salva'; ok++; } else ficou++; });
    gravarChat();
    if (ficou) setTimeout(() => alert(`${ok} salvo${ok === 1 ? '' : 's'}. ${ficou} precisa${ficou === 1 ? '' : 'm'} de subcategoria: toque em "Editar" em cada um.`), 0);
  },
  chatDescartar: v => { const p = propostaDe(v); if (p) { p.estado = 'descartada'; gravarChat(); } },
  chatRepetir: () => { if (Chat.repetir) enviarChat(Chat.repetir.texto, Chat.repetir); return Promise.resolve(); },
  chatLimpar: () => { if (confirm('Limpar a conversa? (apaga só deste aparelho; o que já foi salvo continua no app)')) { Chat.msgs = []; Chat.arquivo = null; Chat.nomeArquivo = ''; gravarChat(); } },
  tkDestaques: () => { ui.tkDest = true; },
  tkFechar: () => { ui.tkDest = false; },
};

// Envio pelo formulário (fora do handler geral de formulários: este não tem data-f).
document.addEventListener('submit', e => {
  if (e.target.id !== 'chat-form') return;
  e.preventDefault();
  const inp = e.target.querySelector('input[name=texto]'), v = inp.value;
  inp.value = '';
  enviarChat(v);
});
// Botão de um cartão dos Destaques: fecha os destaques antes de ir para a tela.
document.addEventListener('click', e => { if (e.target.closest('[data-tk-sai]')) ui.tkDest = false; }, true);
document.addEventListener('click', e => {
  const b = e.target.closest('#chat-form [data-chat]'); if (!b) return;
  const f = $('#chat-form');
  if (b.dataset.chat === 'falar') ouvir(b, f.querySelector('input[name=texto]'), window.SpeechRecognition || window.webkitSpeechRecognition);
  if (b.dataset.chat === 'arquivo') f.querySelector('input[type=file]').click();
});
document.addEventListener('change', async e => {
  if (!e.target.matches('#chat-form input[type=file]')) return;
  const a = e.target.files[0]; e.target.value = '';
  anexarChat(a);
});
document.addEventListener('click', e => {
  if (!e.target.closest('[data-chat-tirar]')) return;
  Chat.arquivo = null; Chat.nomeArquivo = ''; mostrarAnexo();
});
// Colar imagem: Ctrl+V no computador; no celular, segurar na caixa de mensagem → "Colar" (ou a área de transferência do teclado).
document.addEventListener('paste', e => {
  if (!$('#chat-form') || $('#modal')?.open) return;
  const ativo = document.activeElement;
  if (ativo && ativo !== document.body && !ativo.closest('#chat-form') && /^(INPUT|TEXTAREA|SELECT)$/.test(ativo.tagName)) return;
  const a = anexoDoEvento(e.clipboardData); if (!a) return;
  e.preventDefault();
  anexarChat(a, a.name && a.name !== 'image.png' ? a.name : 'imagem colada');
});
// Arrastar a imagem/PDF para a conversa (computador).
document.addEventListener('dragover', e => { if (e.target.closest?.('.chat, .tk')) { e.preventDefault(); e.target.closest('.chat, .tk').classList.add('soltar'); } });
document.addEventListener('dragleave', e => { e.target.closest?.('.chat, .tk')?.classList.remove('soltar'); });
document.addEventListener('drop', e => {
  const alvo = e.target.closest?.('.chat, .tk'); if (!alvo) return;
  e.preventDefault(); alvo.classList.remove('soltar');
  anexarChat(anexoDoEvento(e.dataTransfer));
});
