/* ---------- 🧹 Arrumar dados (aba interna "arrumar", em Mais) ----------
   Acha o que está contando errado ou repetido e corrige com 1 toque (mostrando antes o que muda). Tudo no aparelho, sem IA.
   1. Pagamento de fatura contando como gasto/receita, com o cartão também lançado → Transferência entre contas.
   2. Pix no Crédito (Inter): o Pix que sai da conta e o "Crédito liberado" que entra se anulam; o gasto de verdade é a
      compra no cartão ("Pix cred…") → os dois da conta viram Transferência entre contas.
   3. Nome do banco com o tipo junto ("Inter Debito"/"Inter Crédito") → só o banco (o tipo já fica em "meio").
   4. Possíveis duplicados: mesma conta, tipo, valor e dia, com ids diferentes (para você escolher; "não é" fica no aparelho).
   5. Categorias com o mesmo nome escrito diferente ("Rifas/ Apostas" e "Rifas/Apostas") → juntar numa só.
   As mesmas regras 1 e 2 valem na importação automática do banco (pluggy.js). */

const textoLanc = l => semAcentoApp(`${l.bruto || ''} ${l.desc || ''}`);
// Pagamento da fatura: saída na conta ("pagamento fatura") ou entrada no cartão ("pagamento on line/recebido").
function ehFaturaLanc(l) {
  const t = textoLanc(l);
  if (l.tipo === 'despesa' && l.meio !== 'credito') return /pagamento (de |da )?fatura|pgto fatura|pagto fatura|fatura (do )?cart/.test(t);
  // No cartão, só as formas de "pagamento da fatura recebido" (não qualquer crédito com "pagamento" no nome da loja).
  if (l.tipo === 'receita' && l.meio === 'credito') return /pagamento (recebido|on ?line|efetuado|(de |da )?fatura|debito automatico)|(pagto|pgto) (recebido|on ?line|(de |da )?fatura)/.test(t) && !/estorno|devolu|cashback/.test(t);
  return false;
}
// "Crédito liberado - Pix No Crédito" (entrada na conta quando o Pix é pago com o cartão).
const ehCreditoPixNoCredito = l => l.tipo === 'receita' && /pix no credito|credito liberado/.test(textoLanc(l));
// O Pix que saiu da conta no mesmo dia e valor de um "Pix no Crédito".
// Não mexe no que você classificou à mão e, quando os dois vêm da Pluggy, só na mesma conta.
function pixDaContaDoCredito(rec, lista) {
  return lista.find(l => l.tipo === 'despesa' && l.meio !== 'credito' && l.categoria !== TRANSF && !l.catManual && Math.abs(l.valor - rec.valor) < 0.005 &&
    l.data === rec.data && (l.banco || '') === (rec.banco || '') && (!rec.contaPluggy || !l.contaPluggy || l.contaPluggy === rec.contaPluggy) &&
    /^pix|pix enviado/.test(textoLanc(l)));
}
const temCartaoLancado = () => db.lancamentos.some(l => l.meio === 'credito' && l.tipo === 'despesa');
// Para qual cartão vai o pagamento da fatura: banco citado no texto (ex.: "PAGTO FATURA NUBANK") ou o mesmo banco da conta.
const palavraEm = (t, p) => new RegExp(`(^|[^a-z0-9])${p.replace(/[^a-z0-9]/g, '.')}($|[^a-z0-9])`).test(t);
function bancoDaFatura(l) {
  const t = textoLanc(l);
  return Extrato.BANCOS.find(b => semAcentoApp(b) !== semAcentoApp(l.banco || '') && palavraEm(t, semAcentoApp(b))) || l.banco || '';
}
// As compras desse cartão estão no app (lançadas ou cartão conectado na Pluggy)? Então pagar a fatura é só dinheiro indo da conta
// para o cartão: transferência. Se o cartão não está no app, o pagamento da fatura é o próprio gasto (fica como despesa).
function cartaoNoApp(banco, conectados = []) {
  const b = semAcentoApp(banco), mesmo = x => !b || semAcentoApp(x || '').startsWith(b) || b.startsWith(semAcentoApp(x || '') || '\u0000');
  return conectados.some(mesmo) || db.lancamentos.some(x => x.meio === 'credito' && x.tipo === 'despesa' && mesmo(x.banco));
}
/* Subcategorias da transferência (cadastradas pelo Gustavo; acha pelo nome, sem precisar ser igualzinho):
   fatura → a que tem "fatura"; Pix no Crédito → a que tem "crédito"; entre contas / entre vocês → a que tem "entre", "casal" ou "contas". */
function subTransf(tipo) {
  const subs = subsDe(TRANSF), n = s => semAcentoApp(s);
  if (tipo === 'fatura') return subs.find(s => /fatura/.test(n(s))) || '';
  if (tipo === 'pixcred') return subs.find(s => /credito/.test(n(s)) && !/fatura/.test(n(s))) || '';
  return subs.find(s => /entre|casal|contas|propri/.test(n(s)) && !/fatura|credito/.test(n(s))) || '';
}
const porSubTransf = (l, tipo) => { const s = subTransf(tipo); if (s) l.subcategoria = s; else delete l.subcategoria; };
// Qual das três é este lançamento que já é transferência (para preencher os antigos e o que entra pela triagem).
function subTransfAuto(l) {
  if (ehFaturaLanc(l)) return subTransf('fatura');
  const t = textoLanc(l);
  if (ehCreditoPixNoCredito(l) || /pix cred/.test(t)) return subTransf('pixcred');
  if (l.tipo === 'despesa' && l.meio !== 'credito' && /pix/.test(t) &&
    db.lancamentos.some(x => x !== l && ehCreditoPixNoCredito(x) && x.data === l.data && Math.abs(x.valor - l.valor) < 0.005)) return subTransf('pixcred');
  if (/pix|ted\b|doc\b|transf|entre contas|mesma titularidade/.test(t) || ehEntreCasa(l)) return subTransf('casa');
  return '';
}
const faturaViraTransf = l => ehFaturaLanc(l) && (l.meio === 'credito' || cartaoNoApp(bancoDaFatura(l)));

/* ---------- Pix entre vocês ----------
   Nomes da casa (primeiro + último nome): o do login, o "Nome completo no banco" de cada pessoa (Configurações → Pessoas), o nome
   das pessoas quando tem sobrenome e o dono das contas da Pluggy. Pix/TED com um desses nomes = transferência entre contas. */
const LIGA_NOME = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
function nomesDaCasa() {
  const contas = (typeof cacheBancos !== 'undefined' && cacheBancos && cacheBancos.contas) || [];
  const fontes = [App.usuario?.nome, ...(db.pessoas || []).flatMap(p => [p.nomeBanco, p.nome]), ...contas.map(c => c.dono)];
  const out = new Map();
  fontes.forEach(n => {
    const ps = semAcentoApp(n).split(/[^a-z0-9]+/).filter(p => p.length > 2 && !LIGA_NOME.has(p));
    if (ps.length >= 2) out.set(ps[0] + ' ' + ps[ps.length - 1], [ps[0], ps[ps.length - 1]]);
  });
  return [...out.values()];
}
const ehEntreCasa = (l, nomes = nomesDaCasa()) => /pix|ted\b|doc\b|transf/.test(textoLanc(l)) && nomes.some(n => n.every(p => palavraEm(textoLanc(l), p)));

function achadosArrumar() {
  const ls = db.lancamentos;
  const fatura = ls.filter(l => l.categoria !== TRANSF && faturaViraTransf(l));
  const faturaFica = ls.filter(l => l.categoria !== TRANSF && ehFaturaLanc(l) && !faturaViraTransf(l));
  const nomesCasa = nomesDaCasa(), casal = nomesCasa.length ? ls.filter(l => l.categoria !== TRANSF && ehEntreCasa(l, nomesCasa)) : [];
  const pix = [];
  ls.filter(l => l.categoria !== TRANSF && ehCreditoPixNoCredito(l)).forEach(rec => {
    const par = pixDaContaDoCredito(rec, ls.filter(x => !pix.some(p => p.par === x)));
    pix.push({ rec, par });
  });
  // Banco com o tipo no nome.
  const bancos = {};
  ls.forEach(l => {
    const b = l.banco || ''; if (!b) return;
    const base = Extrato.BANCOS.find(x => semAcentoApp(b).startsWith(semAcentoApp(x)));
    if (base && base !== b && /^(debito|credito|conta|cartao|corrente|cc)\b/.test(semAcentoApp(b.slice(base.length)).trim())) (bancos[b] = bancos[b] || { base, n: 0 }).n++;
  });
  // Possíveis duplicados (mesma conta, tipo, valor e dia).
  let ign = []; try { ign = JSON.parse(localStorage.getItem('apg-dup-ign')) || []; } catch (e) { /* sem armazenamento */ }
  const grupos = new Map();
  // Mesma "chave" do estabelecimento (sem números): Pix do mesmo valor para pessoas diferentes não conta como duplicado.
  ls.forEach(l => { const k = [l.banco || '', l.meio || '', l.tipo, l.valor.toFixed(2), l.data, chaveMov(l.desc)].join('|'); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(l); });
  const dups = [...grupos.values()].filter(g => g.length > 1 && !ign.includes(g.map(l => l.id).sort().join('+')));
  // Categorias com o mesmo nome escrito diferente.
  const norm = n => semAcentoApp(n).replace(/[^a-z0-9]/g, '');
  const porNorm = new Map();
  const nomes = new Set([...listaCategorias().map(c => c.nome), ...ls.map(l => l.categoria).filter(Boolean)]);
  nomes.forEach(n => { const k = norm(n); if (!k) return; if (!porNorm.has(k)) porNorm.set(k, []); porNorm.get(k).push(n); });
  const catsIguais = [...porNorm.values()].filter(g => g.length > 1)
    .map(g => g.map(nome => ({ nome, n: ls.filter(l => l.categoria === nome).length })).sort((a, b) => b.n - a.n));
  return { fatura, faturaFica, casal, nomes: nomesCasa, pix, bancos, dups, catsIguais };
}

function vArrumar() {
  const a = achadosArrumar();
  const lista = (ls, extra) => `<details><summary class="muted small">Ver ${ls.length}</summary>${ls.map(l => `<div class="pl-linha pl-sub"><span>${esc(l.desc)}
    <small>${fmtData(l.data)} · ${esc(l.banco || 'à mão')}${l.meio === 'credito' ? ' (cartão)' : ''} · ${esc(l.categoria)}${extra ? extra(l) : ''}</small></span>
    <b class="${l.tipo === 'receita' ? 'pos' : ''}">${l.tipo === 'receita' ? '+' : '−'}${din(l.valor)}</b></div>`).join('')}</details>`;
  const ok = txt => `<p class="arr-ok">✓ ${txt}</p>`;
  const fatDesp = a.fatura.filter(l => l.tipo === 'despesa'), fatRec = a.fatura.filter(l => l.tipo === 'receita');
  const pixLancs = a.pix.flatMap(p => [p.rec, p.par].filter(Boolean));
  const nBancos = Object.values(a.bancos).reduce((s, x) => s + x.n, 0);
  return `
    <button class="btn mini voltar" data-a="aba" data-v="mais">${IC.voltar} Mais</button>
    <h1 style="margin-top:10px">🧹 Arrumar dados</h1>
    <p class="sub">O que está contando duas vezes ou repetido. Cada correção mostra antes o que muda; dá para desfazer editando o lançamento.</p>
    <div class="arr-grade">
      ${cartaoArrumarCats()}
      <section class="card"><h2>💳 Pagamento de fatura</h2>
        <p class="muted small">As compras do cartão já entram uma a uma. O pagamento da fatura (saída na conta) e o "pagamento recebido" no cartão
          não são gasto nem receita: viram <b>Transferência entre contas</b>.</p>
        ${a.fatura.length ? `<div class="pl-linha"><span>Saídas da conta<small>contando como despesa</small></span><b>${fatDesp.length} · ${din(soma(fatDesp, l => l.valor))}</b></div>
          <div class="pl-linha"><span>Entradas no cartão<small>contando como receita</small></span><b>${fatRec.length} · ${din(soma(fatRec, l => l.valor))}</b></div>
          ${lista(a.fatura)}
          <button class="btn pri" data-a="arrFatura">Corrigir ${a.fatura.length}</button>` : ok('Nada a corrigir.')}
        ${a.faturaFica.length ? `<p class="muted small" style="margin:10px 0 0">${a.faturaFica.length} pagamento${a.faturaFica.length === 1 ? '' : 's'} de fatura
          ${a.faturaFica.length === 1 ? 'fica' : 'ficam'} como despesa, porque as compras desse cartão não estão no app
          (${[...new Set(a.faturaFica.map(bancoDaFatura))].map(b => esc(b || 'sem banco')).join(', ')}). Está certo assim: senão o gasto sumiria.</p>` : ''}
      </section>
      <section class="card"><h2>👫 Pix entre vocês</h2>
        <p class="muted small">Pix ou transferência entre as suas contas e entre você e a outra pessoa da casa é <b>Transferência entre contas</b>:
          o dinheiro continua com vocês. Na importação isso já é automático; aqui corrige os antigos.</p>
        ${!a.nomes.length ? `<p class="tri-aviso" style="margin:0">Coloque o nome completo de cada um (como aparece no Pix) em
            <button class="link" data-a="aba" data-v="dados">Configurações → Pessoas</button>.</p>`
          : `<p class="muted small" style="margin:0 0 6px">Nomes usados: ${a.nomes.map(n => esc(n.join(' … '))).join(' · ')}
            <button class="link" data-a="aba" data-v="dados">ajustar</button></p>
          ${a.casal.length ? `${lista(a.casal)}<button class="btn pri" data-a="arrCasal">Corrigir ${a.casal.length}</button>` : ok('Nada a corrigir.')}`}
      </section>
      <section class="card"><h2>⚡ Pix no Crédito</h2>
        <p class="muted small">Pix pago com o cartão aparece 3 vezes: o Pix saindo da conta, o "Crédito liberado" entrando e a compra no cartão
          ("Pix cred…"). O gasto de verdade é o do cartão; os dois da conta viram <b>Transferência entre contas</b>.</p>
        ${a.pix.length ? `<div class="pl-linha"><span>Casos<small>${a.pix.filter(p => !p.par).length ? `${a.pix.filter(p => !p.par).length} sem o Pix da conta (só o crédito liberado)` : 'cada um com o Pix da conta'}</small></span><b>${a.pix.length} · ${din(soma(a.pix, p => p.rec.valor))}</b></div>
          ${lista(pixLancs)}
          <button class="btn pri" data-a="arrPix">Corrigir ${pixLancs.length} lançamento${pixLancs.length === 1 ? '' : 's'}</button>` : ok('Nada a corrigir.')}
      </section>
      <section class="card"><h2>🏦 Nome do banco</h2>
        <p class="muted small">O tipo (conta ou cartão) já fica guardado à parte; no nome do banco basta o banco. Ajuda a Conta corrente e as buscas.</p>
        ${nBancos ? `${Object.entries(a.bancos).map(([b, x]) => `<div class="pl-linha pl-sub"><span>${esc(b)} → <b>${esc(x.base)}</b></span><b>${x.n}</b></div>`).join('')}
          <button class="btn pri" data-a="arrBancos">Corrigir ${nBancos}</button>` : ok('Nomes de banco certinhos.')}
      </section>
      <section class="card"><h2>🏷️ Categorias repetidas</h2>
        <p class="muted small">O mesmo nome escrito de jeitos diferentes. Escolha qual fica: os lançamentos das outras vão para ela.</p>
        ${a.catsIguais.length ? a.catsIguais.map(g => `<div class="arr-cats">${g.map(c => `<span>${esc(c.nome)} <small class="muted">(${c.n})</small></span>`).join(' · ')}
          <div class="acoes">${g.map(c => `<button class="btn mini" data-a="arrJuntarCat" data-v="${esc(c.nome)}">Ficar com "${esc(c.nome)}"</button>`).join('')}</div></div>`).join('')
          : ok('Sem categorias repetidas.')}
        <p class="muted small" style="margin:10px 0 0">Para juntar categorias diferentes (ex.: "Gatos" e "Areia/Ração Gatos"), abra a categoria em
          <button class="link" data-a="aba" data-v="categorias">Categorias</button> e use "Mover lançamentos". Lá também aparecem as usadas sem cadastro.</p>
      </section>
      <section class="card arr-largo"><h2>👯 Possíveis duplicados</h2>
        <p class="muted small">Mesma conta, mesmo valor, mesmo dia. Pode ser cobrança repetida de verdade (ex.: duas tarifas) — confira no banco antes de apagar.</p>
        ${a.dups.length ? a.dups.slice(0, 30).map(g => `<div class="arr-dup">${g.map(l => `<div class="pl-linha pl-sub"><span>${esc(l.desc)}
            <small>${fmtData(l.data)} · ${esc(l.banco || 'à mão')} · ${esc(l.categoria)}${l.bruto && l.bruto !== l.desc ? ' · ' + esc(l.bruto.slice(0, 50)) : ''}</small></span>
            <b>${din(l.valor)}</b><button class="x" data-a="arrApagar" data-v="${esc(l.id)}" title="Apagar este">🗑</button></div>`).join('')}
          <button class="link" data-a="arrNaoDup" data-v="${esc(g.map(l => l.id).sort().join('+'))}">Não é duplicado</button></div>`).join('')
          : ok('Nenhum possível duplicado.')}
      </section>
    </div>`;
}

// 🗂️ Primeiro passo da organização: sugestão de categoria › subcategoria (sempre para uma que já existe), sem uso e subcategoria pelo histórico.
function cartaoArrumarCats() {
  const sug = mudancasSugeridas(), semUso = catsSemUso(), subs = subsPeloHistorico();
  const semCad = linhasOrganizar().filter(x => !x.c);
  const porCat = {}; lancsSemSub().forEach(l => { porCat[l.categoria] = (porCat[l.categoria] || 0) + 1; });
  const semSub = Object.entries(porCat).sort((a, b) => b[1] - a[1]), nSemSub = soma(semSub, x => x[1]);
  const linha = ({ x, s }) => `<div class="pl-linha pl-sub"><span>${esc(x.nome)} → <b>${esc(s.categoria)}${s.sub ? ' › ' + esc(s.sub) : ''}</b>
    ${seloNatureza(s.natureza)}${x.c ? '' : ' <small class="muted">sem cadastro</small>'}</span><b>${x.n}</b></div>`;
  return `<section class="card arr-largo arr-cats-org"><h2>🗂️ Categorias e subcategorias</h2>
    <p class="muted small">Comece por aqui. A sugestão junta categorias da mesma família dentro de uma que <b>já existe</b>
      (ex.: Mercado → Alimentação › Mercado) — nenhuma categoria nova é inventada. Você confere tudo na tabela antes de salvar.</p>
    ${sug.length ? `${sug.slice(0, 8).map(linha).join('')}
      ${sug.length > 8 ? `<details><summary class="muted small">Ver mais ${sug.length - 8}</summary>${sug.slice(8).map(linha).join('')}</details>` : ''}
      <div class="acoes"><button class="btn pri" data-a="organizarSugestao">Revisar na tabela (${sug.length})</button>
        <button class="btn" data-a="organizarGrupos">Abrir a tabela vazia</button></div>`
      : `<p class="arr-ok">✓ Nenhuma sugestão nova de subcategoria.</p><button class="btn" data-a="organizarGrupos">🗂️ Abrir a tabela</button>`}
    ${semCad.length ? `<p class="muted small" style="margin:10px 0 0">${semCad.length} usada${semCad.length === 1 ? '' : 's'} sem cadastro (${semCad.slice(0, 6).map(x => esc(x.nome)).join(', ')}${semCad.length > 6 ? '…' : ''}):
      ganham cadastro quando você salvar a tabela.</p>` : ''}
    ${semUso.length ? `<h3 class="arr-h3">Sem nenhum lançamento</h3><p class="muted small">Cadastradas, mas nunca usadas. Apague as que não servem.</p>
      <div class="arr-chips">${semUso.map(c => `<span class="arr-chip">${iconeCat(c.nome, c.tipo)} ${esc(c.nome)} <small class="muted">${c.tipo === 'receita' ? 'receita' : ''}</small>
        <button class="x" data-a="arrApagarCat" data-v="${esc(c.nome)}" title="Apagar">🗑</button></span>`).join('')}</div>` : ''}
    ${subs.length ? `<h3 class="arr-h3">Subcategoria pelo histórico</h3><p class="muted small">${subs.length} lançamento${subs.length === 1 ? '' : 's'} sem subcategoria
      que dá para preencher (mesmo estabelecimento já tem subcategoria, ou o nome dela aparece no texto).</p>
      <details><summary class="muted small">Ver</summary>${subs.slice(0, 60).map(({ l, sub }) => `<div class="pl-linha pl-sub"><span>${esc(l.desc)}
        <small>${fmtData(l.data)} · ${esc(l.categoria)} › <b>${esc(sub)}</b></small></span><b>${din(l.valor)}</b></div>`).join('')}</details>
      <button class="btn pri" data-a="arrSubs">Preencher ${subs.length}</button>` : ''}
    <h3 class="arr-h3">Sem subcategoria</h3>
    ${nSemSub ? `<p class="muted small">Todo lançamento precisa de subcategoria (menos transferências). Faltam <b>${nSemSub}</b>. Toque na categoria para
      escolher um a um (já vem a do histórico quando dá); se faltar uma, use "＋ Cadastrar nova…" na lista.</p>
      <div class="arr-chips">${semSub.map(([c, n]) => `<button class="arr-chip arr-chip-btn" data-a="arrSemSub" data-v="${esc(c)}">${iconeCat(c, 'despesa')} ${esc(c)}
        <b>${n}</b>${subsDe(c).length ? '' : ' <small class="muted">nenhuma cadastrada</small>'}</button>`).join('')}</div>`
      : '<p class="arr-ok">✓ Todos os lançamentos têm subcategoria.</p>'}
  </section>`;
}

function corrigirComConfirmacao(ls, texto, aplicar) {
  if (!ls.length || !confirm(`${texto}\n\n${ls.length} lançamento${ls.length === 1 ? '' : 's'} ${ls.length === 1 ? 'vai' : 'vão'} mudar. Continuar?`)) return;
  ls.forEach(aplicar);
  reagir('feliz', 'Arrumadinho! 🧹');
}
const acoesArrumar = {
  arrSemSub: cat => { if (iniciarRevisao({ de: '', ate: '', categoria: cat, subcategoria: '(sem)' })) ui.aba = 'revisao'; },
  arrFatura: () => corrigirComConfirmacao(achadosArrumar().fatura, 'Pagamentos de fatura → Transferência entre contas (saem de receitas e despesas).', l => { l.categoria = TRANSF; porSubTransf(l, 'fatura'); }),
  arrCasal: () => corrigirComConfirmacao(achadosArrumar().casal, 'Pix entre vocês → Transferência entre contas (saem de receitas e despesas).', l => { l.categoria = TRANSF; porSubTransf(l, 'casa'); }),
  arrPix: () => corrigirComConfirmacao(achadosArrumar().pix.flatMap(p => [p.rec, p.par].filter(Boolean)), 'Pix no Crédito: o Pix da conta e o "crédito liberado" → Transferência entre contas. Fica só a compra no cartão.', l => { l.categoria = TRANSF; porSubTransf(l, 'pixcred'); }),
  arrBancos: () => {
    const b = achadosArrumar().bancos;
    corrigirComConfirmacao(db.lancamentos.filter(l => b[l.banco]), Object.entries(b).map(([de, x]) => `"${de}" → "${x.base}"`).join('\n'), l => { l.banco = b[l.banco].base; });
    // A importação do banco passa a usar o nome novo.
    const mem = lerMemPluggy(); Object.values(mem.contas || {}).forEach(c => { if (b[c.banco]) c.banco = b[c.banco].base; }); gravarMemPluggy(mem);
  },
  arrJuntarCat: fica => {
    const g = achadosArrumar().catsIguais.find(x => x.some(c => c.nome === fica)); if (!g) return;
    const outras = g.filter(c => c.nome !== fica).map(c => c.nome);
    corrigirComConfirmacao(db.lancamentos.filter(l => outras.includes(l.categoria)), `Juntar ${outras.map(n => `"${n}"`).join(', ')} em "${fica}".`, l => { l.categoria = fica; });
    // Apaga o cadastro das que sumiram (as padrão ganham a marca de excluída).
    listaCategorias().filter(c => outras.includes(c.nome)).forEach(c => {
      db.categorias = (db.categorias || []).filter(x => x.id !== c.id);
      if (c.padrao) db.categorias.push({ id: c.id, excluida: true });
    });
  },
  arrApagar: v => {
    const l = db.lancamentos.find(x => x.id === v); if (!l) return;
    if (!confirm(`Apagar "${l.desc}" de ${fmtData(l.data)} (${brl(l.valor)})?`)) return;
    db.lancamentos = db.lancamentos.filter(x => x.id !== v);
  },
  arrNaoDup: v => { try { const ign = JSON.parse(localStorage.getItem('apg-dup-ign')) || []; ign.push(v); localStorage.setItem('apg-dup-ign', JSON.stringify(ign.slice(-300))); } catch (e) { /* sem armazenamento */ } },
};
