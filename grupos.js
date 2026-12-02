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
  const top = Object.entries(conta).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : '';
}

/* ---------- campo "Subcategoria" (janela do lançamento e revisão) ---------- */
function campoSub(attrs, categoria, valor, id) {
  return `<input ${attrs} list="${id}" value="${esc(valor || '')}" placeholder="${subsDe(categoria).length ? 'Escolha ou digite' : 'Opcional'}" autocomplete="off">
    <datalist id="${id}">${subsDe(categoria).map(s => `<option value="${esc(s)}">`).join('')}</datalist>`;
}

/* ---------- sugestão para a tabela (o Gustavo confere antes de salvar; nada é criado sem ele salvar) ---------- */
const SUGESTAO_GRUPOS = [
  [/mercado|aliment|delivery|ifood|restaurante|lanche|padaria|acougue|comida|fora de casa/, 'Comida'],
  [/aluguel|condomin|luz|agua|internet|utensil|eletrodom|movel|moveis|moradia|gas\b|casa/, 'Casa'],
  [/gasolina|combust|transporte|uber|estacion|moto|carro|pedagio|onibus/, 'Transporte'],
  [/saude|farmacia|medic|consulta|dentist|exame|academia/, 'Saúde'],
  [/assinatura|streaming|spotify|netflix|claude|youtube|prime|disney|icloud/, 'Assinaturas'],
  [/gato|cachorro|pet|racao|areia|veterin/, 'Pets'],
  [/roupa|barbearia|cabel|cuidados|joia|cosmet|calcado/, 'Pessoal'],
  [/tarifa|taxa|imposto|juros|iof/, 'Banco e impostos'],
  [/lazer|passeio|viage|\brifa|aposta|cinema|festa|show/, 'Lazer'],
  [/curso|faculdade|educa|livro|escola/, 'Educação'],
];
const SUGESTAO_NATUREZA = [
  [/mercado|aluguel|condomin|luz|agua|internet|farmacia|saude|medic|consulta|gasolina|combust|transporte|racao|areia|curso|faculdade|tarifa|taxa|imposto|moradia/, 'essencial'],
  [/fora de casa|delivery|ifood|lanche|streaming|assinatura|lazer|passeio|\brifa|aposta|joia|cinema|festa/, 'futil'],
];
function sugestaoOrganizar(nome) {
  const t = semAcentoApp(nome);
  if (/terceiro|transferencia|investiment|cartao de credito|reembolso|outros/.test(t)) return null;
  const grupo = (SUGESTAO_GRUPOS.find(([re]) => re.test(t)) || [])[1];
  const natureza = (SUGESTAO_NATUREZA.find(([re]) => re.test(t)) || [])[1] || '';
  if (!grupo) return { categoria: nome, sub: '', natureza };
  if (semAcentoApp(grupo) === t) return { categoria: grupo, sub: '', natureza };
  // "Alimentação - Delivery" → sub "Delivery"; "Mercado" → sub "Mercado".
  const sub = nome.split(/\s+-\s+|\//).map(x => x.trim()).filter(Boolean).pop() || nome;
  // "Alimentação" sozinha costuma ser comer fora (mercado e delivery já têm as delas).
  if (/^aliment/i.test(semAcentoApp(sub))) return { categoria: grupo, sub: 'Comer fora', natureza: natureza || 'futil' };
  return { categoria: grupo, sub, natureza };
}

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
function modalOrganizar() {
  const linhas = linhasOrganizar();
  const nomesCat = [...new Set([...listaCategorias().map(c => c.nome), ...linhas.map(x => x.categoria)])].sort(ordemAlfa);
  abrirModal(`<h2>🗂️ Organizar categorias</h2>
    <p class="muted" style="margin-top:-6px">Uma linha para cada categoria de hoje. Diga para qual <b>Categoria</b> e <b>Subcategoria</b> ela vai e a
      <b>classificação</b>. Ex.: "Alimentação - Delivery" → Comida / Delivery / Fútil. Os lançamentos mudam junto e a categoria antiga sai da lista.
      Deixando igual, nada muda. Nenhuma categoria é criada sem você salvar.</p>
    <form class="form" data-f="modal" id="org-form">
      <div class="full acoes"><button type="button" class="btn" data-org="sugerir">✨ Preencher uma sugestão</button>
        <button type="button" class="btn" data-org="limpar">↺ Voltar como está</button></div>
      <datalist id="org-cats">${nomesCat.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="full org-cab"><span>Hoje</span><span>Categoria</span><span>Subcategoria</span><span>Classificação</span></div>
      <div class="full org-lista">${linhas.map((x, k) => `<div class="org-linha" data-k="${k}" data-nome="${esc(x.nome)}">
        <span class="org-nome">${iconeCat(x.nome, 'despesa')} ${esc(x.nome)}<small>${x.n} lanç.${x.c ? '' : ' · sem cadastro'}</small></span>
        <input name="c${k}" list="org-cats" value="${esc(x.categoria)}" aria-label="Categoria (${esc(x.nome)})" autocomplete="off" required>
        <input name="s${k}" value="${esc(x.sub)}" placeholder="—" aria-label="Subcategoria (${esc(x.nome)})" autocomplete="off">
        <select name="n${k}" aria-label="Classificação (${esc(x.nome)})"><option value="">—</option>
          <option value="essencial" ${x.natureza === 'essencial' ? 'selected' : ''}>Essencial</option><option value="futil" ${x.natureza === 'futil' ? 'selected' : ''}>Fútil</option></select>
      </div>`).join('')}</div>
      <p class="muted small full" style="margin:0">Dica: para acabar com uma categoria que não presta, escreva em "Categoria" a que deve ficar no lugar (ex.: Outros).</p>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => aplicarOrganizar(linhas, d));
  const f = $('#org-form');
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-org]'); if (!b) return;
    linhas.forEach((x, k) => {
      if (b.dataset.org === 'limpar') { f['c' + k].value = x.categoria; f['s' + k].value = x.sub; f['n' + k].value = x.natureza; return; }
      if (f['c' + k].value !== x.nome || f['s' + k].value) return;   // só nas linhas que ainda estão iguais a hoje
      const s = sugestaoOrganizar(x.nome); if (!s) return;
      f['c' + k].value = s.categoria; f['s' + k].value = s.sub; if (!f['n' + k].value) f['n' + k].value = s.natureza;
    });
  });
}
function aplicarOrganizar(linhas, d) {
  const mudancas = linhas.map((x, k) => ({ x, cat: String(d['c' + k] || '').trim().replace(/\s+/g, ' '), sub: String(d['s' + k] || '').trim().replace(/\s+/g, ' '), nat: d['n' + k] || '' }))
    .filter(m => m.cat && (m.cat !== m.x.nome || m.sub || m.nat !== (m.x.natureza || '') || (m.x.c && m.x.c.grupo)));
  if (!mudancas.length) return;
  const novas = [...new Set(mudancas.map(m => m.cat))].filter(n => !listaCategorias().some(c => semAcentoApp(c.nome) === semAcentoApp(n)));
  const somem = mudancas.filter(m => semAcentoApp(m.cat) !== semAcentoApp(m.x.nome)).map(m => m.x.nome);
  if (!confirm(`Organizar categorias?\n\n${novas.length ? `Categorias novas (que você digitou): ${novas.join(', ')}\n` : ''}${somem.length ? `Saem da lista (os lançamentos vão para a nova): ${somem.join(', ')}\n` : ''}${mudancas.filter(m => m.sub).length} vão virar subcategoria.`)) return false;
  const tipoDe = nome => (listaCategorias().find(c => c.nome === nome) || {}).tipo;
  mudancas.forEach(m => {
    // Categoria de destino: a que existe (mesmo nome, sem diferença de acento) ou uma nova com o ícone da antiga.
    let destino = listaCategorias().find(c => semAcentoApp(c.nome) === semAcentoApp(m.cat));
    if (!destino) {
      db.categorias = db.categorias || [];
      db.categorias.push({ id: 'cat-' + uid(), nome: m.cat, tipo: tipoDe(m.x.nome) === 'ambos' ? 'ambos' : 'despesa', emoji: (m.x.c && m.x.c.emoji) || '🏷️', img: (m.x.c && m.x.c.img) || '' });
      versaoCats++;
      destino = listaCategorias().find(c => c.nome === m.cat);
    }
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
};
