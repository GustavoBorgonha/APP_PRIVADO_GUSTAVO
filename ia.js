/* ---------- ✨ Preencher com IA (Google Gemini) ----------
   O usuário escreve (ou fala pelo microfone) e/ou manda uma foto ou PDF; a IA devolve os campos e o app abre
   a janela de sempre (lançamento, tarefa ou fornecedor) já preenchida — nada é salvo sem conferir.
   A chamada passa pela ponte do Apps Script (acao "ia"), que guarda a chave do Gemini e confere o login.
   alvo: 'auto' (lançamentos e tarefas) | 'lancamento' | 'tarefa' | 'fornecedor:<id da cotação>'. */

const iaPronta = () => App.modo === 'nuvem' && !!cfgCidades().url;
const DIAS_EXTENSO = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const IA_MAX_PDF = 7 * 1024 * 1024;

function botaoIA(alvo, rotulo = '✨ Com IA', cls = 'btn') {
  return iaPronta() ? `<button class="${cls}" data-a="iaAbrir" data-v="${esc(alvo)}">${rotulo}</button>` : '';
}
// Faixa do Início, estilo "diga o que aconteceu".
function faixaIA() {
  return iaPronta() ? `<button class="ia-faixa" data-a="iaAbrir" data-v="auto"><span class="ia-brilho">✨</span>
    <span><b>Escrever com IA</b><small>"gastei 45 no mercado ontem", "dentista sexta às 14h", foto da nota…</small></span></button>` : '';
}

const IA_TEXTOS = {
  auto: { titulo: 'O que aconteceu?', exemplo: 'Ex.: gastei 45,90 no mercado ontem e 20 de Uber · recebi 300 do freela · dentista sexta às 14h para nós dois' },
  lancamento: { titulo: 'Lançamento com IA', exemplo: 'Ex.: almoço 38 reais hoje, gasolina 150 ontem · ou mande a foto da nota / comprovante' },
  tarefa: { titulo: 'Tarefa com IA', exemplo: 'Ex.: levar o carro na revisão dia 12 às 8h · regar as plantas toda segunda e quinta às 18h' },
  fornecedor: { titulo: 'Fornecedor com IA', exemplo: 'Cole a mensagem do WhatsApp com o orçamento ou mande o PDF / print da proposta' },
};

function modalIA(alvo) {
  if (!iaPronta()) return alert('A IA precisa do login e da ponte do Google (Apps Script) configurada.');
  const [tipo, cotId] = String(alvo || 'auto').split(':');
  const c = tipo === 'fornecedor' ? cotacao(cotId) : null;
  if (tipo === 'fornecedor' && !c) return;
  const tx = IA_TEXTOS[tipo] || IA_TEXTOS.auto;
  const fala = window.SpeechRecognition || window.webkitSpeechRecognition;
  let arquivo = null;
  abrirModal(`
    <h2>✨ ${tx.titulo}</h2>
    ${c ? `<p class="muted" style="margin-top:-6px">Cotação: <b>${esc(c.nome)}</b></p>` : ''}
    <form class="form" data-f="modal" id="ia-form">
      <label class="full">Escreva do seu jeito<textarea name="texto" rows="4" placeholder="${esc(tx.exemplo)}"></textarea></label>
      <div class="full ia-anexos">
        ${fala ? '<button type="button" class="btn" data-ia="falar">🎤 Falar</button>' : ''}
        <button type="button" class="btn" data-ia="arquivo">📎 Foto ou PDF</button>
        <input type="file" accept="image/*,application/pdf" hidden>
        <span class="ia-arq muted small"></span>
      </div>
      <p class="ia-status full" hidden></p>
      <p class="muted small full" style="margin:0">A IA (Google Gemini) só preenche: você confere tudo antes de salvar. O texto e o arquivo vão para o Google.</p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">✨ Preencher</button></div>
    </form>`, d => {
    const texto = String(d.texto || '').trim();
    if (!texto && !arquivo) { alert('Escreva alguma coisa ou escolha uma foto/PDF.'); return false; }
    pedirIA(tipo, c, texto, arquivo);
    return false;   // a janela fica aberta até a IA responder
  });
  const f = $('#ia-form'), inp = f.querySelector('input[type=file]'), nomeArq = f.querySelector('.ia-arq');
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-ia]'); if (!b) return;
    if (b.dataset.ia === 'arquivo') inp.click();
    if (b.dataset.ia === 'falar') ouvir(b, f.texto, fala);
  });
  const anexar = async (a, nome) => {
    if (!a) return;
    nomeArq.textContent = 'Preparando…';
    try { arquivo = await prepararArquivo(a); nomeArq.textContent = '📎 ' + (nome || a.name); } catch (e) { arquivo = null; nomeArq.textContent = ''; alert(e.message); }
  };
  inp.addEventListener('change', () => anexar(inp.files[0]));
  // Colar um print (Ctrl+V / "Colar" no celular) direto na janela.
  f.addEventListener('paste', e => {
    const a = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type) || x.type === 'application/pdf'); if (!a) return;
    e.preventDefault(); anexar(a, 'imagem colada');
  });
}

// Microfone do navegador (Chrome/Android). No iPhone, o 🎤 do próprio teclado também funciona.
function ouvir(botao, campo, Fala) {
  if (botao._rec) { botao._rec.stop(); return; }
  const rec = new Fala(); rec.lang = 'pt-BR'; rec.interimResults = false;
  const antes = campo.value.trim();
  rec.onresult = e => { campo.value = (antes ? antes + ' ' : '') + [...e.results].map(r => r[0].transcript).join(' '); };
  rec.onerror = e => { if (e.error === 'not-allowed') alert('Permita o uso do microfone para falar.'); };
  rec.onend = () => { botao._rec = null; botao.textContent = '🎤 Falar'; };
  botao._rec = rec; botao.textContent = '⏹️ Parar'; rec.start();
}

// Foto: reduz para no máximo 1600 px (JPEG) — mais rápido e suficiente para ler a nota. PDF vai como está.
async function prepararArquivo(a) {
  const base64 = blob => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => erro(new Error('Não consegui ler o arquivo.')); r.readAsDataURL(blob); });
  if (a.type === 'application/pdf') {
    if (a.size > IA_MAX_PDF) throw new Error('PDF muito grande (máximo 7 MB). Mande um print das páginas com o orçamento.');
    return { tipo: a.type, dados: await base64(a) };
  }
  if (!/^image\//.test(a.type)) throw new Error('Escolha uma foto ou um PDF.');
  const url = URL.createObjectURL(a);
  try {
    const img = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error('Não consegui abrir a imagem.')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.85));
    return { tipo: 'image/jpeg', dados: await base64(blob) };
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- instrução para a IA ---------- */
function instrucaoIA(tipo, c) {
  const h = hoje(), dia = DIAS_EXTENSO[new Date(h + 'T12:00').getDay()];
  const base = `Você preenche formulários do app pessoal "Meu Controle" (Brasil, português, valores em R$).
Hoje é ${dia}, ${h} (fuso de Brasília).
Leia o texto e/ou o arquivo (foto de nota fiscal, comprovante, print, PDF) e responda SÓ com um JSON no formato pedido, sem comentários.
Não invente: o que não dá para saber fica "" (texto), null (número) ou [] (lista).
Datas AAAA-MM-DD, horas HH:MM (24 h), valores como número com ponto decimal (1.234,56 → 1234.56).
Datas relativas ("ontem", "sexta", "dia 5") são calculadas a partir de hoje: para gastos, o passado mais recente; para compromissos, o próximo.
Se algo estiver ambíguo, explique em "aviso" (curto, em português).`;
  const partes = [base];
  if (tipo === 'auto' || tipo === 'lancamento') {
    partes.push(`LANÇAMENTOS (dinheiro que entrou ou saiu): lista "lancamentos" com itens
{"tipo":"despesa"|"receita","valor":número,"desc":"descrição curta, ex.: Mercado Giassi, Uber, Salário","categoria":"uma das categorias abaixo","subcategoria":"","data":"AAAA-MM-DD","fixo":false,"conta":"","recarga":false}
Vários gastos no texto = um item para cada.
EXTRATO (print ou PDF de extrato/fatura/app de banco ou de vale, com uma LISTA de movimentos, cada um com data e valor) = um item para CADA linha da lista, sem pular nenhuma, inclusive entradas ("+") e saídas ("-"); a descrição vem do nome do estabelecimento como aparece (pode encurtar). Não junte linhas iguais.
Nota fiscal, cupom ou comprovante de UMA compra = um item com o TOTAL pago (não item por item), salvo pedido contrário.
Data sem ano (ex.: 06/12) = o ano mais recente em que essa data não fica depois de hoje.
"conta": "alelo" se for o cartão Alelo ou outro vale-refeição/alimentação (app Meu Alelo, "Seu benefício caiu", "benefício"); "dinheiro" se pago em dinheiro vivo; senão "". "recarga": true só para a entrada do benefício/recarga do vale.
Sem data citada = hoje. "fixo": true só se disser que repete todo mês (aluguel, assinatura…).
Categorias de despesa: ${nomesCats('despesa').join(', ')}.${listaCategorias().some(c => (c.subs || []).length) ? `
Subcategorias (use "subcategoria" só com uma destas, da categoria escolhida; senão ""): ${listaCategorias().filter(c => (c.subs || []).length).map(c => `${c.nome}: ${c.subs.map(x => x.nome).join(', ')}`).join('; ')}.` : ''}
Categorias de receita: ${nomesCats('receita').join(', ')}.`);
  }
  if (tipo === 'auto' || tipo === 'tarefa') {
    const ps = pessoas().map(p => p.nome.split(' ')[0]), quem = eu();
    partes.push(`TAREFAS / COMPROMISSOS (agenda): lista "tarefas" com itens
{"titulo":"o que fazer, curto","data":"AAAA-MM-DD","hora":"HH:MM","horaFim":"HH:MM ou vazio","repete":"nao"|"diaria"|"semanal"|"mensal","dias":[números 0=domingo…6=sábado, só se semanal],"ate":"AAAA-MM-DD ou vazio (fim da repetição; 'por 2 anos' = hoje + 2 anos)","para":[nomes],"soLembrete":false,"obs":"endereço, telefone, detalhes"}
Rotina (todo dia, toda segunda…) usa "repete"; a "data" é o primeiro dia. "soLembrete": true para avisos que não precisam ser marcados como feitos (ex.: horário de trabalho).
${ps.length ? `Pessoas: ${ps.join(', ')}. ${quem ? `Quem está escrevendo é ${quem.nome.split(' ')[0]} ("eu", "me").` : ''} "nós", "a gente", "nós dois" = todas. Sem pessoa citada: [].` : 'Deixe "para" como [].'}`);
  }
  if (tipo === 'auto') partes.push('Responda {"lancamentos":[...],"tarefas":[...],"aviso":""}. Use só a lista que fizer sentido; a outra fica [].');
  else if (tipo === 'lancamento') partes.push('Responda {"lancamentos":[...],"aviso":""}.');
  else if (tipo === 'tarefa') partes.push('Responda {"tarefas":[...],"aviso":""}.');
  else if (tipo === 'fornecedor') {
    partes.push(`ORÇAMENTO DE FORNECEDOR para a cotação "${c.nome}". Responda
{"fornecedor":{"nome":"empresa ou profissional","contato":"WhatsApp, @instagram ou site","valores":{${(c.componentes || []).map(k => `"${k}":número ou null`).join(',')}},"dados":{${(c.campos || []).map(k => `"${k}":"texto curto"`).join(',')}},"obs":"resumo do que inclui, hora extra, condições, validade"},"aviso":""}
"valores" = preço de cada parte em R$, como está na proposta (não some partes nem invente; o que não aparece fica null). Use exatamente essas chaves.
Se houver mais de um pacote, use o mais completo e cite os outros (com preço) em "obs".`);
  }
  return partes.join('\n\n');
}

/* ---------- pedido à ponte e resultado ---------- */
async function pedirIA(tipo, c, texto, arquivo) {
  const f = $('#ia-form'), st = f?.querySelector('.ia-status'), bt = f?.querySelector('button.pri');
  const status = (msg, erro) => { if (!st) return; st.hidden = !msg; st.textContent = msg; st.classList.toggle('erro', !!erro); };
  if (bt) { bt.disabled = true; bt.textContent = 'Pensando…'; }
  status('A IA está lendo…');
  try {
    const j = await chamarPonte({ acao: 'ia', instrucao: instrucaoIA(tipo, c), texto, arquivo }, 90000);
    const r = lerRespostaIA(j.resposta);
    const fila = montarFilaIA(tipo, c, r);
    if (!fila.length) { status(r.aviso ? '🤔 ' + r.aviso : '🤔 A IA não encontrou nada para preencher. Tente escrever de outro jeito.', true); return; }
    fecharModal();
    if (r.aviso) alert('✨ ' + r.aviso);
    abrirFilaIA(fila);
  } catch (e) {
    status(/fetch|network|load failed|abort/i.test(e.message) ? 'Sem conexão com a ponte do Google. Tente de novo.' : e.message, true);
  } finally {
    if (bt && bt.isConnected) { bt.disabled = false; bt.textContent = '✨ Preencher'; }
  }
}

function lerRespostaIA(texto) {
  const t = String(texto || '').replace(/^\s*```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t) || {}; } catch (e) { /* tenta o trecho entre chaves */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  try { return JSON.parse(t.slice(a, b + 1)) || {}; } catch (e) { throw new Error('A IA respondeu num formato que não entendi. Tente de novo.'); }
}

const dataOk = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '';
// Gasto lido de um print não fica no futuro: data sem ano que a IA pôs no ano errado volta um ano.
const dataSemFuturo = d => { if (!d || d <= hoje()) return d; const a = `${+d.slice(0, 4) - 1}${d.slice(4)}`; return a <= hoje() ? a : d; };
const horaOk = h => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
const numIA = v => typeof v === 'number' ? Math.abs(v) : String(v ?? '').trim() ? Math.abs(parseValor(v)) : null;

// Transforma a resposta em uma fila de janelas para conferir (uma por item).
function montarFilaIA(tipo, c, r) {
  const fila = [];
  if (tipo === 'fornecedor') {
    const fo = r.fornecedor || (Array.isArray(r.fornecedores) && r.fornecedores[0]);
    if (!fo || !String(fo.nome || '').trim()) return fila;
    const acha = (lista, k) => lista.find(x => semAcentoApp(x) === semAcentoApp(k));
    const valores = {}, dados = {};
    Object.entries(fo.valores || {}).forEach(([k, v]) => { const kk = acha(c.componentes || [], k), n = numIA(v); if (kk && n !== null && !isNaN(n)) valores[kk] = n; });
    Object.entries(fo.dados || {}).forEach(([k, v]) => { const kk = acha(c.campos || [], k); if (kk && String(v ?? '').trim()) dados[kk] = String(v).trim(); });
    fila.push({ tipo: 'fornecedor', c, dados: { nome: String(fo.nome).trim(), status: Object.keys(valores).length ? 'recebido' : 'pedido',
      contato: String(fo.contato || '').trim(), valores, dados, nota: 0, obs: String(fo.obs || '').trim() } });
    return fila;
  }
  const lista = x => Array.isArray(x) ? x : [];
  const sugerir = memoriaHistorico();
  lista(r.lancamentos).forEach(l => {
    const tp = l && l.tipo === 'receita' ? 'receita' : 'despesa', valor = numIA(l && l.valor);
    const desc = String((l && l.desc) || '').trim();
    if (!desc && !valor) return;
    // O histórico do próprio app manda na categoria (ex.: esse mercado sempre foi "Alimentação"); depois, a da IA.
    const hist = desc && sugerir({ tipo: tp, desc, bruto: '' });
    const cats = nomesCats(tp), daIA = cats.find(x => semAcentoApp(x) === semAcentoApp(l.categoria));
    const categoria = (hist && hist.categoria) || daIA || 'Outros';
    const subIA = subsDe(categoria).find(x => semAcentoApp(x) === semAcentoApp(l.subcategoria || ''));
    const sub = subIA || subPeloHistorico({ categoria, desc, bruto: '' });
    // Conta: Alelo (vale, fora dos totais) ou dinheiro em casa; a recarga do vale segue a categoria da última recarga.
    const conta = semAcentoApp(l.conta || ''), alelo = /alelo|vale|benefic/.test(conta), recarga = alelo && tp === 'receita' && (!!l.recarga || /benefic|recarga/.test(semAcentoApp(desc)));
    const dados = { tipo: tp, valor: valor || '', desc, categoria, ...(sub ? { subcategoria: sub } : {}), data: dataSemFuturo(dataOk(l.data)) || hoje(), fixo: !!l.fixo,
      ...(alelo ? { ...ALELO } : /dinheiro/.test(conta) ? { ...DINHEIRO } : {}) };
    if (recarga) {
      const u = recargasAlelo().pop();
      Object.assign(dados, { recarga: true, desc: 'Recarga Alelo', categoria: u ? u.categoria : TRANSF }); delete dados.subcategoria;
      if (u && u.subcategoria) dados.subcategoria = u.subcategoria;
    }
    // Já está no app (mesmo tipo e valor, até 1 dia de diferença, mesma conta quando dá para saber)? Fica marcado para não salvar duas vezes.
    if (valor && db.lancamentos.some(x => x.tipo === tp && Math.abs(x.valor - valor) < 0.005 && Math.abs(diasEntre(x.data, dados.data)) <= 1 &&
      (!dados.meio || !x.meio || x.meio === dados.meio))) dados._dup = true;
    fila.push({ tipo: 'lancamento', dados });
  });
  lista(r.tarefas).forEach(t => {
    if (!t || !String(t.titulo || '').trim()) return;
    const repete = REPETE_T[t.repete] ? t.repete : 'nao';
    const nomes = lista(t.para).map(n => semAcentoApp(n).split(' ')[0]).filter(Boolean);
    const para = (db.pessoas || []).filter(p => nomes.some(n => semAcentoApp(p.nome).startsWith(n))).map(p => p.id);
    const pre = { titulo: String(t.titulo).trim(), data: dataOk(t.data) || hoje(), hora: horaOk(t.hora), horaFim: horaOk(t.horaFim), mais: [], repete,
      dias: repete === 'semanal' ? lista(t.dias).map(Number).filter(n => n >= 0 && n <= 6) : [], ate: repete === 'nao' ? '' : dataOk(t.ate),
      soLembrete: !!t.soLembrete, obs: String(t.obs || '').trim() };
    if (para.length) pre.para = para;
    fila.push({ tipo: 'tarefa', dados: pre });
  });
  return fila;
}

// Abre as janelas uma depois da outra: salvar passa para a próxima; cancelar encerra.
function abrirFilaIA(fila, n = 0) {
  const item = fila[n]; if (!item) return;
  const pre = { ...item.dados, _ia: { n: n + 1, total: fila.length, depois: () => setTimeout(() => abrirFilaIA(fila, n + 1), 0) } };
  if (item.tipo === 'lancamento') modalLanc(null, pre.tipo, pre);
  else if (item.tipo === 'tarefa') modalTarefa(null, pre.data, pre);
  else if (item.tipo === 'fornecedor') modalFornecedor(item.c, null, pre);
}
// Título das janelas preenchidas pela IA ("✨ 1 de 3").
const marcaIA = pre => pre && pre._ia ? ` <span class="ia-marca">✨ ${pre._ia.total > 1 ? pre._ia.n + ' de ' + pre._ia.total : 'IA'}</span>` : '';
const aviseIA = pre => pre && pre._ia ? '<p class="ia-confira full">✨ Preenchido pela IA: confira antes de salvar.</p>' : '';

const acoesIA = {
  iaAbrir: v => modalIA(v),
};
