/* ---------- 🗂️ Categorias principais (grupos), subcategorias e essencial/fútil ----------
   Cada categoria pode ficar "dentro de" uma categoria principal (campo `grupo` no cadastro da categoria, ex.: "Mercado",
   "Delivery" e "Comer fora" dentro de "Comida"; "Spotify", "Netflix" e "Claude" dentro de "Assinaturas") e ser marcada como
   essencial ou fútil (`natureza`). O lançamento continua guardando só a subcategoria (`l.categoria`): nada muda no que já existe.
   Categoria sem grupo é principal dela mesma. Tudo fica no cadastro das categorias (coleção "categorias"), então vale nos
   dois celulares. Usado em: seletor de categoria (agrupado), tela Categorias, "Para onde foi o dinheiro" e o chat. */

const NATUREZA = { essencial: { nome: 'Essencial', cor: 'ess' }, futil: { nome: 'Fútil', cor: 'fut' } };
const infoCat = nome => { listaCategorias(); return ((cacheCats && cacheCats.porNome.get(nome)) || [])[0] || null; };
const grupoDe = nome => (infoCat(nome) && infoCat(nome).grupo) || nome;
const naturezaDe = nome => (infoCat(nome) && infoCat(nome).natureza) || '';
const gruposExistentes = () => [...new Set(listaCategorias().map(c => c.grupo).filter(Boolean))].sort(ordemAlfa);
const seloNatureza = n => NATUREZA[n] ? `<span class="nat ${NATUREZA[n].cor}">${NATUREZA[n].nome}</span>` : '';

// Lista de categorias agrupada: [[grupo, [categorias]]], principal primeiro dentro do grupo, "sem grupo" no fim.
function categoriasAgrupadas(lista) {
  const grupos = new Map();
  lista.forEach(c => { const g = c.grupo || (lista.some(x => x.grupo === c.nome) ? c.nome : ''); if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(c); });
  return [...grupos.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || ordemAlfa(a[0], b[0]))
    .map(([g, cs]) => [g, cs.sort((a, b) => (a.nome === g ? -1 : b.nome === g ? 1 : ordemAlfa(a.nome, b.nome)))]);
}

// Grava grupo/natureza de uma categoria (padrão ganha um registro de ajuste com o mesmo id).
function definirGrupo(c, grupo, natureza) {
  db.categorias = db.categorias || [];
  const g = String(grupo || '').trim().replace(/\s+/g, ' ');
  const dados = { grupo: g && semAcentoApp(g) !== semAcentoApp(c.nome) ? g : '', natureza: NATUREZA[natureza] ? natureza : '' };
  if (c.solta) { db.categorias.push({ id: 'cat-' + uid(), nome: c.nome, tipo: c.tipo, emoji: '🏷️', img: '', ...dados }); return; }
  const i = db.categorias.findIndex(x => x.id === c.id);
  if (i >= 0) Object.assign(db.categorias[i], dados); else db.categorias.push({ id: c.id, ...dados });
}

/* ---------- sugestão para começar (o Gustavo confere antes de salvar) ---------- */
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
  [/sitio|computador|eletronic/, 'Outros gastos'],
];
const SUGESTAO_NATUREZA = [
  [/mercado|aluguel|condomin|luz|agua|internet|farmacia|saude|medic|consulta|gasolina|combust|transporte|racao|areia|curso|faculdade|tarifa|taxa|imposto|moradia|contas/, 'essencial'],
  [/fora de casa|delivery|ifood|lanche|streaming|assinatura|lazer|passeio|\brifa|aposta|joia|cinema|festa/, 'futil'],
];
function sugestaoGrupo(c) {
  const t = semAcentoApp(c.nome);
  if (/terceiro|transferencia|investiment|cartao de credito|reembolso/.test(t)) return { grupo: '', natureza: '' };
  return { grupo: (SUGESTAO_GRUPOS.find(([re]) => re.test(t)) || [])[1] || '', natureza: (SUGESTAO_NATUREZA.find(([re]) => re.test(t)) || [])[1] || '' };
}

/* ---------- 🗂️ Organizar: todas as categorias numa tabela ---------- */
function modalOrganizarGrupos(sugerir) {
  const uso = {};
  db.lancamentos.forEach(l => { uso[l.categoria] = (uso[l.categoria] || 0) + 1; });
  // Cadastradas + as usadas em despesas sem cadastro (ao salvar com grupo/natureza, ganham cadastro).
  const cadastradas = listaCategorias().filter(c => c.tipo !== 'receita' && !CATS_FIXAS.includes(c.nome));
  const soltas = [...new Set(db.lancamentos.filter(l => l.tipo === 'despesa').map(l => l.categoria))]
    .filter(n => n && !CATS_FIXAS.includes(n) && !listaCategorias().some(c => c.nome === n))
    .map(nome => ({ nome, solta: true, tipo: db.lancamentos.some(l => l.categoria === nome && l.tipo === 'receita') ? 'ambos' : 'despesa' }));
  const cats = cadastradas.concat(soltas).sort((a, b) => ordemAlfa(a.grupo || a.nome, b.grupo || b.nome) || ordemAlfa(a.nome, b.nome));
  const grupos = gruposExistentes();
  abrirModal(`<h2>🗂️ Organizar categorias</h2>
    <p class="muted" style="margin-top:-6px">Diga dentro de qual <b>categoria principal</b> cada uma fica (ex.: Mercado → Comida) e se o gasto é
      <b>essencial</b> ou <b>fútil</b>. Deixe "Dentro de" vazio para ela ser principal. Os lançamentos não mudam.</p>
    <form class="form" data-f="modal" id="org-form">
      <div class="full acoes"><button type="button" class="btn" data-org="sugerir">✨ Preencher sugestão nos vazios</button></div>
      <datalist id="grupos-dl">${[...new Set([...grupos, ...SUGESTAO_GRUPOS.map(x => x[1])])].map(g => `<option value="${esc(g)}">`).join('')}</datalist>
      <div class="full org-lista">${cats.map((c, k) => {
        const s = sugerir ? sugestaoGrupo(c) : {};
        const g = c.grupo || s.grupo || '', n = c.natureza || s.natureza || '';
        return `<div class="org-linha"><span class="org-nome">${iconeCat(c.nome, 'despesa')} ${esc(c.nome)}<small>${uso[c.nome] || 0} lanç.${c.solta ? ' · sem cadastro' : ''}</small></span>
          <input name="g${k}" list="grupos-dl" value="${esc(g)}" placeholder="principal" aria-label="Dentro de (${esc(c.nome)})" autocomplete="off">
          <select name="n${k}" aria-label="Essencial ou fútil (${esc(c.nome)})"><option value="">—</option>
            <option value="essencial" ${n === 'essencial' ? 'selected' : ''}>Essencial</option><option value="futil" ${n === 'futil' ? 'selected' : ''}>Fútil</option></select></div>`;
      }).join('')}</div>
      <div class="modal-acoes full"><button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    cats.forEach((c, k) => { if ((d['g' + k] || '') !== (c.grupo || '') || (d['n' + k] || '') !== (c.natureza || '')) definirGrupo(c, d['g' + k], d['n' + k]); });
    reagir('feliz', 'Categorias organizadas! 🗂️');
  });
  $('#org-form').addEventListener('click', e => {
    if (!e.target.closest('[data-org=sugerir]')) return;
    const f = $('#org-form');
    cats.forEach((c, k) => {
      const s = sugestaoGrupo(c);
      if (!f['g' + k].value && s.grupo) f['g' + k].value = s.grupo;
      if (!f['n' + k].value && s.natureza) f['n' + k].value = s.natureza;
    });
  });
}

/* ---------- Finanças: para onde foi o dinheiro, por categoria principal ---------- */
function cartaoParaOnde(despesas) {
  const total = soma(despesas, x => x.valor);
  if (!total) return '<div class="card fin-cats"><h2>Para onde foi o dinheiro</h2><div class="muted small">Sem despesas no mês.</div></div>';
  const porGrupo = new Map();
  despesas.forEach(x => {
    const g = grupoDe(x.categoria);
    if (!porGrupo.has(g)) porGrupo.set(g, { v: 0, subs: new Map() });
    const G = porGrupo.get(g); G.v += x.valor; G.subs.set(x.categoria, (G.subs.get(x.categoria) || 0) + x.valor);
  });
  const grupos = [...porGrupo.entries()].sort((a, b) => b[1].v - a[1].v);
  const nat = { essencial: 0, futil: 0, '': 0 };
  despesas.forEach(x => { nat[naturezaDe(x.categoria)] += x.valor; });
  const pct = v => (v / total * 100).toFixed(0);
  return `<div class="card fin-cats"><h2>Para onde foi o dinheiro</h2>
    ${nat.essencial || nat.futil ? `<div class="nat-barra"><i class="ess" style="flex:${nat.essencial}"></i><i class="fut" style="flex:${nat.futil}"></i><i class="sem" style="flex:${nat['']}"></i></div>
      <div class="nat-leg"><span><span class="nat ess">Essencial</span> ${din(nat.essencial)} · ${pct(nat.essencial)}%</span>
        <span><span class="nat fut">Fútil</span> ${din(nat.futil)} · ${pct(nat.futil)}%</span>
        ${nat[''] ? `<span class="muted">sem classificar ${din(nat[''])}</span>` : ''}</div>` : ''}
    <div class="pilha">${grupos.map(([g, x], i) => `<i class="c${i % 8}" style="flex:${x.v}" title="${esc(g)}"></i>`).join('')}</div>
    ${grupos.map(([g, x], i) => {
      const subs = [...x.subs.entries()].sort((a, b) => b[1] - a[1]);
      const linha = `<span class="ponto c${i % 8}"></span><span>${iconeCat(infoCat(g) ? g : subs[0][0], 'despesa')} ${esc(g)}${subs.length === 1 && subs[0][0] === g ? ' ' + seloNatureza(naturezaDe(g)) : ''}</span>
        <span class="muted small">${pct(x.v)}%</span><span class="small">${din(x.v)}</span>`;
      return subs.length === 1 && subs[0][0] === g ? `<div class="cat">${linha}</div>`
        : `<details class="cat-g"><summary class="cat">${linha}</summary>${subs.map(([c, v]) => `<div class="cat sub"><span></span>
            <span>${iconeCat(c, 'despesa')} ${esc(c)} ${seloNatureza(naturezaDe(c))}</span><span class="muted small">${pct(v)}%</span><span class="small">${din(v)}</span></div>`).join('')}</details>`;
    }).join('')}
    ${!listaCategorias().some(c => c.grupo || c.natureza) ? '<p class="muted small" style="margin:10px 0 0"><button class="link" data-a="organizarGrupos">🗂️ Organizar em categorias principais e essencial/fútil</button></p>' : ''}
  </div>`;
}

const acoesGrupos = {
  organizarGrupos: () => modalOrganizarGrupos(!listaCategorias().some(c => c.grupo || c.natureza)),
};
