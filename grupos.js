/* ---------- 🗂️ Categoria, subcategoria e classificação (essencial/fútil) ----------
   O lançamento tem `categoria` (ex.: "Comida") e, opcional, `subcategoria` (ex.: "Delivery").
   As subcategorias ficam no cadastro da categoria: `subs: [{ nome, natureza }]`; `natureza` também na categoria (vale quando o
   lançamento não tem subcategoria). Classificação: `essencial` | `futil` (`NATUREZA`).
   O app NÃO cria categoria sozinho: só o que o Gustavo digita e salva (janela da categoria, do lançamento ou a tabela "Organizar").
   "🗂️ Organizar" (`modalOrganizar`): uma linha por categoria que existe hoje → para qual Categoria / Subcategoria ela vai e a
   classificação. Ao salvar, os lançamentos (e agendados/triagem) mudam junto e a categoria antiga sai da lista: serve para limpar.
   A subcategoria de um lançamento novo (importação/triagem) vem do histórico (`subPeloHistorico`). */

const NATUREZA = { essencial: { nome: 'Essencial', cor: 'ess' }, futil: { nome: 'Fútil', cor: 'fut' } };
const infoCat = nome => { listaCategorias(); return ((cacheCats && cacheCats.porNome.get(nome)) || [])[0] || null; };
const subsDe = nome => ((infoCat(nome) || {}).subs || []).map(s => s.nome).sort(ordemAlfa);
function naturezaDe(categoria, sub) {
  const c = infoCat(categoria); if (!c) return '';
  const s = sub && (c.subs || []).find(x => x.nome === sub);
  return (s && s.natureza) || c.natureza || '';
}
const naturezaLanc = l => naturezaDe(l.categoria, l.subcategoria);
const seloNatureza = n => NATUREZA[n] ? `<span class="nat ${NATUREZA[n].cor}">${NATUREZA[n].nome}</span>` : '';
const nomeCatSub = l => l.subcategoria ? `${l.categoria} › ${l.subcategoria}` : l.categoria;

// Registro de ajuste da categoria (padrão ganha um com o mesmo id; as criadas já têm).
function registroCat(c) {
  db.categorias = db.categorias || [];
  let r = db.categorias.find(x => x.id === c.id);
  if (!r) { r = { id: c.id }; db.categorias.push(r); }
  return r;
}
// Garante a subcategoria no cadastro da categoria (só para o que o usuário escolheu/digitou).
function registrarSub(categoria, sub, natureza) {
  const c = infoCat(categoria), nome = String(sub || '').trim().replace(/\s+/g, ' ');
  if (!c || !nome) return;
  const r = registroCat(c);
  r.subs = (r.subs || c.subs || []).slice();
  const s = r.subs.find(x => semAcentoApp(x.nome) === semAcentoApp(nome));
  if (s) { if (natureza !== undefined) s.natureza = NATUREZA[natureza] ? natureza : ''; }
  else r.subs.push({ nome, natureza: NATUREZA[natureza] ? natureza : '' });
  versaoCats++;
}
// Subcategoria mais usada para o mesmo estabelecimento na mesma categoria (para importação e triagem).
function subPeloHistorico(l) {
  if (!l.categoria || !subsDe(l.categoria).length) return '';
  const k = chaveMov(l.desc), kb = chaveMov(l.bruto || ''), conta = {};
  db.lancamentos.forEach(x => {
    if (!x.subcategoria || x.categoria !== l.categoria || x === l) return;
    if ((k && chaveMov(x.desc) === k) || (kb && chaveMov(x.bruto || '') === kb)) conta[x.subcategoria] = (conta[x.subcategoria] || 0) + 1;
  });
  const cad = subsDe(l.categoria);
  const top = Object.entries(conta).filter(([s]) => cad.includes(s)).sort((a, b) => b[1] - a[1])[0];
  if (top) return top[0];
  // Sem histórico: o nome da subcategoria aparece no texto (ex.: "Cashback" em "Cred Pontos Cashback").
  const t = normCat(`${l.desc || ''} ${l.bruto || ''}`);
  return cad.find(s => normCat(s).length >= 4 && t.includes(normCat(s))) || '';
}

/* ---------- seletor "Subcategoria" (todas as telas): só as cadastradas, obrigatório ----------
   Todo lançamento precisa de subcategoria (menos "Transferência entre contas"). A lista mostra só as cadastradas na categoria;
   "＋ Cadastrar nova…" pergunta o nome e cadastra (o listener abaixo). opc.filtro: para filtros ("Todas" e "(sem)"), sem obrigação. */
// (window.TESTE_SEM_SUB: só os testes antigos, de antes da subcategoria, desligam a obrigação.)
const subObrigatoria = cat => !!cat && cat !== TRANSF && !window.TESTE_SEM_SUB;
const subValida = (cat, sub) => !subObrigatoria(cat) || subsDe(cat).includes(sub);
const NOVA_SUB = '__nova__';
function campoSub(attrs, categoria, valor, _id, opc = {}) {
  const subs = subsDe(categoria);
  if (opc.filtro) return `<select ${attrs}><option value="">Todas</option><option value="(sem)" ${valor === '(sem)' ? 'selected' : ''}>(sem subcategoria)</option>
    ${subs.map(s => `<option value="${esc(s)}" ${s === valor ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
  const obrig = subObrigatoria(categoria);
  // Sem categoria, ou "Transferência entre contas" sem nenhuma cadastrada: não precisa. Com cadastradas, mostra (opcional na transferência).
  if (!categoria || (!obrig && !subs.length && categoria !== TRANSF)) return `<select ${attrs} disabled><option value="">— (não precisa)</option></select>`;
  return `<select ${attrs} data-subsel data-cat="${esc(categoria)}" ${obrig ? 'required' : ''}>
    <option value="">${!obrig ? '— (opcional)' : subs.length ? 'Escolha a subcategoria' : 'Nenhuma cadastrada — cadastre ↓'}</option>
    ${subs.map(s => `<option value="${esc(s)}" ${s === valor ? 'selected' : ''}>${esc(s)}</option>`).join('')}
    <option value="${NOVA_SUB}">＋ Cadastrar nova…</option></select>`;
}
// Categoria usada sem cadastro ganha cadastro (para poder ter subcategorias). Só por ação do usuário.
function garantirCadastro(nome) {
  if (infoCat(nome)) return infoCat(nome);
  const ts = new Set(db.lancamentos.filter(l => l.categoria === nome).map(l => l.tipo));
  db.categorias = db.categorias || [];
  db.categorias.push({ id: 'cat-' + uid(), nome, tipo: ts.size > 1 ? 'ambos' : ts.has('receita') ? 'receita' : 'despesa', emoji: emojiFamilia(nome), img: '' });
  versaoCats++;
  return infoCat(nome);
}
// "＋ Cadastrar nova…": roda antes dos outros listeners (captura); cancelando, volta ao que estava.
document.addEventListener('focusin', e => { if (e.target.matches?.('select[data-subsel]')) e.target.dataset.antes = e.target.value; });
document.addEventListener('change', e => {
  const s = e.target; if (!s.matches?.('select[data-subsel]')) return;
  if (s.value !== NOVA_SUB) { s.dataset.antes = s.value; return; }
  const cat = s.dataset.cat, nome = String(prompt(`Nova subcategoria de "${cat}":`) || '').trim().replace(/\s+/g, ' ');
  if (!nome || nome === NOVA_SUB) { s.value = s.dataset.antes || ''; e.stopImmediatePropagation(); return; }
  garantirCadastro(cat);
  registrarSub(cat, nome);
  salvar();
  const final = subsDe(cat).find(x => semAcentoApp(x) === semAcentoApp(nome)) || nome;
  if (![...s.options].some(o => o.value === final)) s.querySelector(`option[value="${NOVA_SUB}"]`).insertAdjacentHTML('beforebegin', `<option value="${esc(final)}">${esc(final)}</option>`);
  s.value = final; s.dataset.antes = final;
}, true);
const avisoSub = cat => alert(`Escolha a subcategoria de "${cat}".\nSe não tiver a certa, use "＋ Cadastrar nova…" no fim da lista.`);
// Lançamentos que ainda estão sem subcategoria (para o Arrumar dados e o Início).
const lancsSemSub = () => db.lancamentos.filter(l => !subValida(l.categoria, l.subcategoria));

/* ---------- sugestão para a tabela (o Gustavo confere antes de salvar; nada é criado sem ele salvar) ----------
   Sempre para uma categoria que JÁ EXISTE (cadastrada ou usada nos lançamentos): cada família tem nomes de categoria principal
   em ordem de preferência; a primeira que existir vira a principal e as outras da família viram subcategoria dela.
   Ex.: "Mercado" → Alimentação › Mercado; "Alimentação - Delivery" → Alimentação › Delivery. Família sem principal = fica como está. */
const FAMILIAS_CAT = [
  { re: /mercado|aliment|delivery|ifood|restaurante|lanche|padaria|acougue|comida|fora de casa/, principais: ['Alimentação', 'Comida'], emoji: '🍽️' },
  { re: /aluguel|condomin|luz|agua|internet|utensil|eletrodom|movel|moveis|moradia|gas\b|casa/, principais: ['Moradia', 'Casa'], emoji: '🏠' },
  { re: /gasolina|combust|transporte|uber|estacion|moto|carro|pedagio|onibus/, principais: ['Transporte', 'Carro'], emoji: '🚗' },
  { re: /saude|farmacia|medic|consulta|dentist|exame|academia/, principais: ['Saúde'], emoji: '💊' },
  { re: /assinatura|streaming|spotify|netflix|claude|youtube|prime|disney|icloud/, principais: ['Assinaturas'], emoji: '📺' },
  { re: /gato|cachorro|\bpet|racao|areia|veterin/, principais: ['Pets', 'Gatos', 'Cachorro'], emoji: '🐱' },
  { re: /roupa|barbearia|cabel|cuidados|joia|cosmet|calcado/, principais: ['Cuidados pessoais', 'Pessoal'], emoji: '💈' },
  { re: /tarifa|taxa|imposto|juros|iof/, principais: ['Banco e impostos', 'Taxas e impostos', 'Taxas/Impostos', 'Impostos', 'Tarifas bancárias'], emoji: '🏦' },
  { re: /lazer|passeio|viage|\brifa|aposta|cinema|festa|show/, principais: ['Lazer', 'Passeios'], emoji: '🎉' },
  { re: /curso|faculdade|educa|livro|escola/, principais: ['Educação'], emoji: '📚' },
];
const SUGESTAO_NATUREZA = [
  [/mercado|aluguel|condomin|luz|agua|internet|farmacia|saude|medic|consulta|gasolina|combust|transporte|racao|areia|curso|faculdade|tarifa|taxa|imposto|moradia/, 'essencial'],
  [/fora de casa|delivery|ifood|lanche|streaming|assinatura|lazer|passeio|\brifa|aposta|joia|cinema|festa/, 'futil'],
];
const normCat = n => semAcentoApp(n || '').replace(/[^a-z0-9]/g, '');
// Nomes que podem ser destino na tabela: categorias de despesa cadastradas + as usadas em despesas sem cadastro + "Outros".
function catsExistentes() {
  const cad = listaCategorias().filter(c => c.tipo !== 'receita' && c.nome !== TRANSF).map(c => c.nome);
  const soltas = db.lancamentos.filter(l => l.tipo === 'despesa' && l.categoria && l.categoria !== TRANSF).map(l => l.categoria);
  return [...new Set([...cad, ...soltas, 'Outros'])].sort(ordemAlfa);
}
function sugestaoOrganizar(nome, existentes = catsExistentes()) {
  const t = semAcentoApp(nome);
  if (/terceiro|transferencia|investiment|cartao de credito|reembolso|outros/.test(t)) return null;
  const natureza = (SUGESTAO_NATUREZA.find(([re]) => re.test(t)) || [])[1] || '';
  const fam = FAMILIAS_CAT.find(f => f.re.test(t));
  const porNorm = new Map(existentes.map(n => [normCat(n), n]));
  const principal = fam && fam.principais.map(p => porNorm.get(normCat(p))).find(Boolean);
  if (!principal || normCat(principal) === normCat(nome)) return { categoria: nome, sub: '', natureza };
  // "Alimentação - Delivery" → "Delivery" (só tira o começo quando é o nome da principal).
  const partes = nome.split(/\s+-\s+/);
  const sub = partes.length > 1 && normCat(partes[0]) === normCat(principal) ? partes.slice(1).join(' - ') : nome;
  return { categoria: principal, sub, natureza };
}
const emojiFamilia = nome => (FAMILIAS_CAT.find(f => f.principais.some(p => normCat(p) === normCat(nome))) || {}).emoji || '🏷️';

/* ---------- 🗂️ Organizar / limpar categorias ---------- */
function linhasOrganizar() {
  const uso = {};
  db.lancamentos.forEach(l => { uso[l.categoria] = (uso[l.categoria] || 0) + 1; });
  const cad = listaCategorias().filter(c => c.tipo !== 'receita' && !CATS_FIXAS.includes(c.nome));
  const soltas = [...new Set(db.lancamentos.filter(l => l.tipo === 'despesa').map(l => l.categoria))]
    .filter(n => n && !CATS_FIXAS.includes(n) && !listaCategorias().some(c => c.nome === n));
  return cad.map(c => ({ nome: c.nome, c, n: uso[c.nome] || 0 })).concat(soltas.map(nome => ({ nome, c: null, n: uso[nome] || 0 })))
    .map(x => ({ ...x,
      // Sobra da versão anterior ("dentro de"): já vem como Categoria = principal e Subcategoria = ela mesma.
      categoria: (x.c && x.c.grupo) || x.nome, sub: x.c && x.c.grupo ? x.nome : '', natureza: (x.c && x.c.natureza) || '' }))
    .sort((a, b) => ordemAlfa(a.nome, b.nome));
}
// O que a sugestão muda (para o Arrumar dados mostrar antes de abrir a tabela).
function mudancasSugeridas() {
  const ex = catsExistentes();
  return linhasOrganizar().map(x => ({ x, s: sugestaoOrganizar(x.nome, ex) }))
    .filter(({ x, s }) => s && x.categoria === x.nome && !x.sub && (s.categoria !== x.nome || s.sub));
}
function modalOrganizar(opc = {}) {
  const linhas = linhasOrganizar();
  const existentes = catsExistentes();
  linhas.forEach(x => { if (!existentes.includes(x.categoria)) existentes.push(x.categoria); });
  existentes.sort(ordemAlfa);
  const iCat = n => existentes.indexOf(n);
  const ex = catsExistentes();
  const ini = linhas.map(x => {
    const s = opc.sugerir && x.categoria === x.nome && !x.sub ? sugestaoOrganizar(x.nome, ex) : null;
    return s ? { categoria: s.categoria, sub: s.sub, natureza: x.natureza || s.natureza } : x;
  });
  abrirModal(`<h2>🗂️ Organizar categorias</h2>
    <p class="muted" style="margin-top:-6px">Uma linha para cada categoria de hoje. Escolha em qual <b>Categoria</b> (só as que já existem) ela fica,
      a <b>Subcategoria</b> e a <b>classificação</b>. Ex.: "Mercado" → Alimentação › Mercado › Essencial. Os lançamentos mudam junto e a
      categoria antiga sai da lista. Para acabar com uma que não presta, escolha "Outros". As usadas sem cadastro ganham cadastro ao salvar.</p>
    <form class="form" data-f="modal" id="org-form">
      <div class="full acoes"><button type="button" class="btn" data-org="sugerir">✨ Preencher uma sugestão</button>
        <button type="button" class="btn" data-org="limpar">↺ Voltar como está</button></div>
      ${existentes.map((n, i) => `<datalist id="org-sub-${i}">${subsDe(n).map(s => `<option value="${esc(s)}">`).join('')}</datalist>`).join('')}
      <div class="full org-cab"><span>Hoje</span><span>Categoria</span><span>Subcategoria</span><span>Classificação</span></div>
      <div class="full org-lista">${linhas.map((x, k) => `<div class="org-linha" data-k="${k}" data-nome="${esc(x.nome)}">
        <span class="org-nome">${iconeCat(x.nome, 'despesa')} ${esc(x.nome)}<small>${x.n} lanç.${x.c ? '' : ' · sem cadastro'}</small></span>
        <select name="c${k}" aria-label="Categoria (${esc(x.nome)})">${existentes.map(n => `<option value="${esc(n)}" ${n === ini[k].categoria ? 'selected' : ''}>${esc(n === x.nome ? n + ' (fica)' : n)}</option>`).join('')}</select>
        <input name="s${k}" list="org-sub-${iCat(ini[k].categoria)}" value="${esc(ini[k].sub)}" placeholder="—" aria-label="Subcategoria (${esc(x.nome)})" autocomplete="off">
        <select name="n${k}" aria-label="Classificação (${esc(x.nome)})"><option value="">—</option>
          <option value="essencial" ${ini[k].natureza === 'essencial' ? 'selected' : ''}>Essencial</option><option value="futil" ${ini[k].natureza === 'futil' ? 'selected' : ''}>Fútil</option></select>
      </div>`).join('')}</div>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => aplicarOrganizar(linhas, d));
  const f = $('#org-form');
  f.addEventListener('change', e => {
    const m = /^c(\d+)$/.exec(e.target.name || ''); if (!m) return;
    const k = +m[1], sub = f['s' + k];
    sub.setAttribute('list', 'org-sub-' + iCat(e.target.value));
    // Indo para outra categoria sem subcategoria escrita: sugere o próprio nome de hoje como subcategoria.
    if (e.target.value !== linhas[k].nome && !sub.value) sub.value = linhas[k].nome;
    if (e.target.value === linhas[k].nome && sub.value === linhas[k].nome) sub.value = '';
  });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-org]'); if (!b) return;
    linhas.forEach((x, k) => {
      if (b.dataset.org === 'limpar') { f['c' + k].value = x.categoria; f['s' + k].value = x.sub; f['n' + k].value = x.natureza; }
      else if (f['c' + k].value === x.nome && !f['s' + k].value) {   // só nas linhas que ainda estão iguais a hoje
        const s = sugestaoOrganizar(x.nome, ex); if (!s) return;
        f['c' + k].value = s.categoria; f['s' + k].value = s.sub; if (!f['n' + k].value) f['n' + k].value = s.natureza;
      }
      f['s' + k].setAttribute('list', 'org-sub-' + iCat(f['c' + k].value));
    });
  });
}
function aplicarOrganizar(linhas, d) {
  const existentes = catsExistentes();
  const todas = linhas.map((x, k) => ({ x, cat: String(d['c' + k] || ''), sub: String(d['s' + k] || '').trim().replace(/\s+/g, ' '), nat: d['n' + k] || '' }));
  // Só categorias que já existem (cadastradas ou usadas): a tabela não cria nenhuma.
  if (todas.some(m => !existentes.includes(m.cat) && m.cat !== m.x.categoria)) { alert('Escolha a categoria na lista (só as que já existem).'); return false; }
  const muda = m => m.cat !== m.x.nome || m.sub || m.nat !== (m.x.natureza || '') || (m.x.c && m.x.c.grupo) || !m.x.c;
  const mudancas = todas.filter(m => m.cat && muda(m));
  if (!mudancas.length) return;
  // Uma categoria não pode receber outras e, ao mesmo tempo, ir para outra.
  const saem = new Set(mudancas.filter(m => m.cat !== m.x.nome).map(m => m.x.nome));
  const errada = mudancas.find(m => m.cat !== m.x.nome && saem.has(m.cat));
  if (errada) { alert(`"${errada.x.nome}" vai para "${errada.cat}", mas "${errada.cat}" também está indo para outra categoria. Escolha a categoria final.`); return false; }
  const semCad = n => !listaCategorias().some(c => c.nome === n);
  const ganham = [...new Set(mudancas.map(m => m.cat))].filter(semCad);
  const somem = mudancas.filter(m => m.cat !== m.x.nome).map(m => `${m.x.nome} → ${m.cat}${m.sub ? ' › ' + m.sub : ''}`);
  if (!confirm(`Organizar categorias?\n\n${somem.length ? `Saem da lista (os lançamentos vão junto):\n${somem.join('\n')}\n\n` : ''}${ganham.length ? `Ganham cadastro (já eram usadas): ${ganham.join(', ')}\n` : ''}${mudancas.filter(m => m.sub).length} subcategoria(s).`)) return false;
  mudancas.forEach(m => {
    // Destino: a categoria que existe; a usada sem cadastro ganha cadastro (ícone da família).
    const destino = garantirCadastro(m.cat);
    const mesma = destino.nome === m.x.nome;
    // Lançamentos, agendados e triagem que usam a categoria antiga.
    const ajustar = o => { if (o.categoria !== m.x.nome) return; o.categoria = destino.nome; if (m.sub) o.subcategoria = m.sub; else if (!mesma) delete o.subcategoria; };
    db.lancamentos.forEach(ajustar);
    (db.agendados || []).forEach(ajustar);
    (ui.triagem?.itens || []).forEach(ajustar);
    if (m.sub) registrarSub(destino.nome, m.sub, m.nat);
    else { const r = registroCat(destino); r.natureza = NATUREZA[m.nat] ? m.nat : ''; }
    // A antiga sai da lista (a padrão fica marcada como excluída); as subcategorias dela vão junto para a nova.
    if (!mesma && m.x.c) {
      (m.x.c.subs || []).forEach(s => registrarSub(destino.nome, s.nome, s.natureza));
      db.categorias = (db.categorias || []).filter(c => c.id !== m.x.c.id);
      if (m.x.c.padrao) db.categorias.push({ id: m.x.c.id, excluida: true });
    }
    const r = (db.categorias || []).find(c => c.id === destino.id); if (r) delete r.grupo;
    versaoCats++;
  });
  reagir('feliz', 'Categorias organizadas! 🗂️');
}

/* ---------- Arrumar dados: categorias sem uso e subcategoria pelo histórico ---------- */
// Cadastradas sem nenhum lançamento/agendado e sem subcategorias (nem servem de principal na sugestão).
function catsSemUso() {
  const usadas = new Set([...db.lancamentos, ...(db.agendados || [])].map(o => o.categoria));
  const principais = new Set(mudancasSugeridas().map(m => m.s.categoria));
  return listaCategorias().filter(c => !CATS_FIXAS.includes(c.nome) && !usadas.has(c.nome) && !(c.subs || []).length && !principais.has(c.nome));
}
// Lançamentos sem subcategoria numa categoria que já tem subcategorias: o histórico do estabelecimento ou o nome da sub no texto.
function subsPeloHistorico() {
  const out = [];
  db.lancamentos.forEach(l => {
    if (l.subcategoria || !l.categoria) return;
    const subs = subsDe(l.categoria); if (!subs.length) return;
    const sub = (l.categoria === TRANSF && subTransfAuto(l)) || subPeloHistorico(l);
    if (sub) out.push({ l, sub });
  });
  return out;
}

/* ---------- Finanças: para onde foi o dinheiro (categoria → subcategorias) e essencial × fútil ---------- */
function cartaoParaOnde(despesas) {
  const total = soma(despesas, x => x.valor);
  if (!total) return '<div class="card fin-cats"><h2>Para onde foi o dinheiro</h2><div class="muted small">Sem despesas no mês.</div></div>';
  const porCat = new Map();
  despesas.forEach(x => {
    if (!porCat.has(x.categoria)) porCat.set(x.categoria, { v: 0, subs: new Map() });
    const C = porCat.get(x.categoria), s = x.subcategoria || '';
    C.v += x.valor; C.subs.set(s, (C.subs.get(s) || 0) + x.valor);
  });
  const cats = [...porCat.entries()].sort((a, b) => b[1].v - a[1].v);
  const nat = { essencial: 0, futil: 0, '': 0 };
  despesas.forEach(x => { nat[naturezaLanc(x)] += x.valor; });
  const pct = v => (v / total * 100).toFixed(0);
  return `<div class="card fin-cats"><h2>Para onde foi o dinheiro</h2>
    ${nat.essencial || nat.futil ? `<div class="nat-barra"><i class="ess" style="flex:${nat.essencial}"></i><i class="fut" style="flex:${nat.futil}"></i><i class="sem" style="flex:${nat['']}"></i></div>
      <div class="nat-leg"><span><span class="nat ess">Essencial</span> ${din(nat.essencial)} · ${pct(nat.essencial)}%</span>
        <span><span class="nat fut">Fútil</span> ${din(nat.futil)} · ${pct(nat.futil)}%</span>
        ${nat[''] ? `<span class="muted">sem classificar ${din(nat[''])}</span>` : ''}</div>` : ''}
    <div class="pilha">${cats.map(([c, x], i) => `<i class="c${i % 8}" style="flex:${x.v}" title="${esc(c)}"></i>`).join('')}</div>
    ${cats.map(([c, x], i) => {
      const subs = [...x.subs.entries()].sort((a, b) => b[1] - a[1]);
      const temSub = subs.some(([s]) => s);
      const linha = `<span class="ponto c${i % 8}"></span><span>${iconeCat(c, 'despesa')} ${esc(c)}${temSub ? '' : ' ' + seloNatureza(naturezaDe(c))}</span>
        <span class="muted small">${pct(x.v)}%</span><span class="small">${din(x.v)}</span>`;
      return !temSub ? `<div class="cat">${linha}</div>`
        : `<details class="cat-g"><summary class="cat">${linha}</summary>${subs.map(([s, v]) => `<div class="cat sub"><span></span>
            <span>${s ? esc(s) : '<i>sem subcategoria</i>'} ${seloNatureza(naturezaDe(c, s))}</span><span class="muted small">${pct(v)}%</span><span class="small">${din(v)}</span></div>`).join('')}</details>`;
    }).join('')}
    ${!listaCategorias().some(c => (c.subs || []).length || c.natureza) ? '<p class="muted small" style="margin:10px 0 0"><button class="link" data-a="organizarGrupos">🗂️ Organizar em categoria, subcategoria e essencial/fútil</button></p>' : ''}
  </div>`;
}

const acoesGrupos = {
  organizarGrupos: () => modalOrganizar(),
  organizarSugestao: () => modalOrganizar({ sugerir: true }),
  arrApagarCat: nome => {
    const c = catsSemUso().find(x => x.nome === nome); if (!c || !confirm(`Apagar a categoria "${nome}"? Ela não tem nenhum lançamento.`)) return;
    db.categorias = (db.categorias || []).filter(x => x.id !== c.id);
    if (c.padrao) db.categorias.push({ id: c.id, excluida: true });
    versaoCats++;
  },
  arrSubs: () => {
    const lista = subsPeloHistorico();
    if (!lista.length || !confirm(`Preencher a subcategoria de ${lista.length} lançamento${lista.length === 1 ? '' : 's'} pelo histórico?`)) return;
    lista.forEach(({ l, sub }) => { l.subcategoria = sub; });
    reagir('feliz', 'Subcategorias preenchidas! 🗂️');
  },
};
