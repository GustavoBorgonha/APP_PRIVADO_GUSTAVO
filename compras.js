/* ---------- 🛒 Lista de compras (aba interna "compras", dentro de Agenda) ----------
   db.compras (coleção "compras", em EXTRAS): um documento por PRODUTO, que fica guardado para sempre:
   { id, nome, secao, qtd, naLista, compras: ['AAAA-MM-DD', …] (dias em que foi comprado, últimas 60), criadoEm }.
   Adicionar = naLista true. Marcar como comprado = naLista false + registra o dia (dá para desfazer no mesmo dia).
   Sugestões (sem IA, sem custo): pelo intervalo médio entre as compras de cada produto (ex.: leite a cada ~7 dias);
   quando a próxima compra "vence" em até 2 dias e o produto não está na lista, ele aparece como sugestão.
   Gasto médio semanal com mercado vem dos lançamentos da categoria "Mercado" (últimas 8 semanas). */

const SECOES = [
  ['Hortifrúti', '🥬', /banana|maca|maçã|laranja|limao|limão|tomate|alface|cebola|alho|batata|cenoura|fruta|verdura|legume|abacate|mamao|mamão|uva|morango|pepino|brocolis|brócolis|couve|repolho|abobrinha|melancia|melao|melão|pimentao|pimentão|cheiro|salsinha/],
  ['Carnes', '🥩', /carne|frango|peixe|linguica|linguiça|bacon|presunto|salsicha|patinho|acem|acém|alcatra|picanha|costela|file|filé|peito|coxa|hamburguer|hambúrguer|carne moida/],
  ['Laticínios', '🧀', /leite|queijo|iogurte|manteiga|requeij|creme de leite|nata|mussarela|muçarela|ovo|ovos/],
  ['Padaria', '🥖', /pao|pão|bisnaga|bolo|torrada|biscoito|bolacha|rosca/],
  ['Mercearia', '🥫', /arroz|feijao|feijão|macarrao|macarrão|farinha|acucar|açúcar|sal\b|oleo|óleo|azeite|cafe|café|molho|extrato|milho|ervilha|atum|sardinha|aveia|granola|cereal|tempero|vinagre|achocolatado|maionese|ketchup|mostarda/],
  ['Bebidas', '🥤', /agua|água|suco|refri|refrigerante|cerveja|vinho|cha\b|chá|energetico|energético|leite de coco/],
  ['Congelados', '🧊', /congelad|sorvete|pizza|lasanha|nuggets|polpa/],
  ['Limpeza', '🧽', /detergente|sabao|sabão|amaciante|desinfetante|agua sanitaria|água sanitária|esponja|saco de lixo|multiuso|alcool|álcool|vassoura|pano/],
  ['Higiene', '🧴', /papel higienico|papel higiênico|shampoo|xampu|condicionador|sabonete|pasta de dente|creme dental|escova|desodorante|absorvente|fio dental|cotonete/],
  ['Pet', '🐾', /racao|ração|areia|petisco/],
];
const SECAO_OUTROS = ['Outros', '🛍️'];
const secaoDe = nome => (SECOES.find(([, , re]) => re.test(semAcentoApp(nome)) || re.test(String(nome).toLowerCase())) || SECAO_OUTROS)[0];
const iconeSecao = s => (SECOES.find(x => x[0] === s) || SECAO_OUTROS)[1];
const produto = id => (db.compras || []).find(x => x.id === id);
const produtoPorNome = nome => (db.compras || []).find(x => semAcentoApp(x.nome) === semAcentoApp(nome));

// "2 leite, pão, banana x6" → [{ nome, qtd }]
function lerItensCompra(texto) {
  return String(texto || '').split(/[,;\n]+| e (?=\S)/).map(t => t.trim()).filter(Boolean).map(t => {
    let qtd = '', nome = t;
    const a = /^(\d+(?:[.,]\d+)?\s*(?:kg|g|l|ml|un|pct|cx|dz)?)\s+(.+)$/i.exec(t), b = /^(.+?)\s+x\s*(\d+)$/i.exec(t);
    if (a) { qtd = a[1]; nome = a[2]; } else if (b) { nome = b[1]; qtd = b[2]; }
    nome = nome.replace(/^(de|do|da)\s+/i, '');
    return { nome: nome.charAt(0).toUpperCase() + nome.slice(1), qtd };
  });
}
function adicionarCompras(texto) {
  db.compras = db.compras || [];
  let n = 0;
  lerItensCompra(texto).forEach(({ nome, qtd }) => {
    const p = produtoPorNome(nome);
    if (p) { p.naLista = true; if (qtd) p.qtd = qtd; }
    else db.compras.push({ id: 'cp-' + uid(), nome, secao: secaoDe(nome), qtd, naLista: true, compras: [], criadoEm: hoje() });
    n++;
  });
  return n;
}

/* ---------- sugestões pelo histórico ---------- */
function ritmoProduto(p) {
  const ds = [...new Set(p.compras || [])].sort();
  if (ds.length < 2) return null;
  const ints = ds.slice(1).map((d, k) => diasEntre(ds[k], d)).filter(x => x > 0);
  if (!ints.length) return null;
  const media = Math.round(ints.slice(-6).reduce((s, x) => s + x, 0) / Math.min(6, ints.length));
  const ultima = ds[ds.length - 1];
  return { media, ultima, proxima: somaDias(ultima, media), vezes: ds.length };
}
function sugestoesCompras() {
  const limite = somaDias(hoje(), 2);
  return (db.compras || []).filter(p => !p.naLista).map(p => ({ p, r: ritmoProduto(p) }))
    .filter(x => x.r && x.r.media <= 45 && x.r.proxima <= limite && diasEntre(x.r.ultima, hoje()) <= x.r.media * 3)
    .sort((a, b) => a.r.proxima.localeCompare(b.r.proxima)).slice(0, 12);
}
const textoRitmo = r => r.media <= 8 ? 'toda semana' : r.media <= 16 ? 'a cada ~2 semanas' : `a cada ~${r.media} dias`;
function gastoMercadoSemana() {
  const desde = somaDias(hoje(), -56);
  const l = db.lancamentos.filter(x => x.tipo === 'despesa' && x.categoria === 'Mercado' && x.data >= desde && x.data <= hoje());
  return l.length ? soma(l, x => x.valor) / 8 : 0;
}

/* ---------- tela ---------- */
function abasAgenda(atual) {
  return `<div class="seg" role="tablist">
    <button role="tab" class="${atual === 'calendario' ? 'on' : ''}" data-a="aba" data-v="calendario">📅 Calendário</button>
    <button role="tab" class="${atual === 'compras' ? 'on' : ''}" data-a="aba" data-v="compras">🛒 Compras${(db.compras || []).some(p => p.naLista) ? ` <span class="seg-n">${db.compras.filter(p => p.naLista).length}</span>` : ''}</button>
  </div>`;
}
function vCompras() {
  const lista = (db.compras || []).filter(p => p.naLista);
  const porSecao = {};
  lista.forEach(p => (porSecao[p.secao || 'Outros'] = porSecao[p.secao || 'Outros'] || []).push(p));
  const ordem = [...SECOES.map(s => s[0]), 'Outros'].filter(s => porSecao[s]);
  const comprados = (db.compras || []).filter(p => !p.naLista && (p.compras || []).includes(hoje()));
  const sug = sugestoesCompras(), gasto = gastoMercadoSemana();
  return `
    <div class="topo"><div><h1>Agenda</h1><p class="sub" style="margin:0">Compromissos e lista de compras do casal.</p></div></div>
    ${abasAgenda('compras')}
    <form class="card compra-add" data-f="compra" autocomplete="off">
      <input name="texto" placeholder="Adicionar: leite, 2 pão, banana x6…" aria-label="Itens para adicionar" enterkeyhint="done">
      <button class="btn pri">Adicionar</button>
    </form>
    ${sug.length ? `<div class="card compra-sug"><div class="topo secao"><h2>💡 Hora de comprar de novo?</h2>
        <button class="link" data-a="compraTodasSug">Adicionar todas</button></div>
      <p class="muted small" style="margin:-6px 0 10px">Pelo histórico: produtos que vocês costumam comprar e já está na hora.</p>
      <div class="chat-sugs">${sug.map(({ p, r }) => `<button class="chip-btn" data-a="compraSug" data-v="${esc(p.id)}" title="Última: ${fmtData(r.ultima)}">+ ${esc(p.nome)} <small class="muted">${textoRitmo(r)}</small></button>`).join('')}</div>
    </div>` : ''}
    <div class="card compra-lista">
      <div class="topo secao"><h2>🛒 Para comprar ${lista.length ? `<small class="muted">(${lista.length})</small>` : ''}</h2>
        ${gasto ? `<span class="muted small" title="Média das últimas 8 semanas na categoria Mercado">~${din(gasto)}/semana no mercado</span>` : ''}</div>
      ${ordem.length ? ordem.map(s => `<div class="compra-secao"><span>${iconeSecao(s)} ${esc(s)}</span></div>
        ${porSecao[s].sort((a, b) => a.nome.localeCompare(b.nome)).map(p => `<label class="compra-item">
          <input type="checkbox" data-c="compraFeita" data-i="${esc(p.id)}">
          <span class="compra-nome">${esc(p.nome)}${p.qtd ? ` <small>${esc(p.qtd)}</small>` : ''}</span>
          <button type="button" class="x" data-a="compraEditar" data-v="${esc(p.id)}" title="Editar" aria-label="Editar ${esc(p.nome)}">✎</button>
          <button type="button" class="x" data-a="compraTirar" data-v="${esc(p.id)}" title="Tirar da lista" aria-label="Tirar ${esc(p.nome)} da lista">✕</button>
        </label>`).join('')}`).join('')
      : `<div class="vazio">${panda('preguica')}Lista vazia. Adicione o que precisa comprar.</div>`}
      ${comprados.length ? `<details class="compra-feitos"><summary class="muted small">✓ Comprados hoje (${comprados.length})</summary>
        ${comprados.map(p => `<div class="compra-item feito"><span class="compra-nome">${esc(p.nome)}</span><button class="link" data-a="compraDesfazer" data-v="${esc(p.id)}">desfazer</button></div>`).join('')}</details>` : ''}
    </div>
    <p class="muted small">Dica: no chat do Início dá para dizer "coloca leite e pão na lista".</p>`;
}

function modalProduto(p) {
  abrirModal(`<h2>${esc(p.nome)}</h2>
    <form class="form" data-f="modal">
      <label class="full">Nome<input name="nome" required value="${esc(p.nome)}"></label>
      <label>Quantidade<input name="qtd" value="${esc(p.qtd || '')}" placeholder="Ex.: 2, 1 kg, 6 un"></label>
      <label>Seção<select name="secao">${[...SECOES.map(s => s[0]), 'Outros'].map(s => `<option ${s === p.secao ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      ${(p.compras || []).length ? `<p class="muted small full" style="margin:0">Comprado ${p.compras.length}x${ritmoProduto(p) ? ` · ${textoRitmo(ritmoProduto(p))}` : ''} · última vez em ${fmtData(p.compras[p.compras.length - 1])}</p>` : ''}
      <div class="modal-acoes full"><button type="button" class="btn perigo" data-a="compraApagar" data-v="${esc(p.id)}" style="margin-right:auto">Apagar do histórico</button>
        <button type="button" class="btn" data-a="fecharModal">Cancelar</button><button class="btn pri">Salvar</button></div>
    </form>`, d => {
    const nome = String(d.nome || '').trim(); if (!nome) return false;
    Object.assign(p, { nome, qtd: String(d.qtd || '').trim(), secao: d.secao || secaoDe(nome) });
  });
}

// Marcar/desmarcar (chamado pelo "change" geral do app).
function mudouCompra(el) {
  if (el.dataset.c !== 'compraFeita') return false;
  const p = produto(el.dataset.i); if (!p) return true;
  if (el.checked) { p.naLista = false; p.compras = [...(p.compras || []).filter(d => d !== hoje()), hoje()].slice(-60); }
  return true;
}

const acoesCompras = {
  compraSug: v => { const p = produto(v); if (p) p.naLista = true; },
  compraTodasSug: () => sugestoesCompras().forEach(({ p }) => { p.naLista = true; }),
  compraTirar: v => { const p = produto(v); if (p) p.naLista = false; },
  compraEditar: v => { const p = produto(v); if (p) modalProduto(p); },
  compraDesfazer: v => { const p = produto(v); if (p) { p.naLista = true; p.compras = (p.compras || []).filter(d => d !== hoje()); } },
  compraApagar: v => {
    if (!confirm('Apagar este produto e o histórico de compras dele?')) return;
    db.compras = (db.compras || []).filter(x => x.id !== v); fecharModal();
  },
};
