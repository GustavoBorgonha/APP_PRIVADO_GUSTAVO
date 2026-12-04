/* ---------- 📈 Previsão do fim do mês, metas mensais dos planos e resumo da semana ----------
   Tudo calculado no aparelho, com os dados do app (sem IA, sem custo).
   - previsaoMes(): saldo do mês até hoje + agendados ainda não confirmados do mês (a receber − a pagar) − parcelas do cartão
     que ainda vão cair no mês − gastos de rotina que ainda faltam. Rotina = categorias que aparecem em TODOS os últimos meses
     completos com dados (até 6, mínimo 3); para cada uma, valor típico do mês (mediana) − o que já foi gasto nela neste mês
     (conta e cartão). Fora: fixos, agendados, parcelas, fatura, categorias desmarcadas e gastos marcados "fora da rotina".
   - metaDoMes(p): quanto guardar neste mês para o plano chegar na meta na data (falta no começo do mês ÷ meses) e quanto já foi.
   - resumoSemana(): vai junto com as tarefas para a ponte (acao "tarefas"); no domingo à noite a ponte manda no Telegram. */

// Categorias que NÃO contam no "dia a dia" (escolhidas no detalhe; por aparelho). Padrão: Investimentos.
function lerForaDiaADia() { try { const v = JSON.parse(localStorage.getItem('apg-prev-fora')); return Array.isArray(v) ? v : ['Investimentos']; } catch (e) { return ['Investimentos']; } }
function gravarForaDiaADia(v) { try { localStorage.setItem('apg-prev-fora', JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }

function previsaoMes() {
  const m = mesAtual(), [a, mm] = m.split('-').map(Number);
  const diasNoMes = new Date(a, mm, 0).getDate(), diasRest = diasNoMes - +hoje().slice(8);
  const l = lancMes(m).filter(contaNoSaldo);
  const receitasMes = soma(l.filter(x => x.tipo === 'receita'), x => x.valor), despesasMes = soma(l.filter(x => x.tipo === 'despesa'), x => x.valor);
  const agora = receitasMes - despesasMes;
  const futuros = pendentesNoMes(m);
  const aReceber = soma(futuros.filter(o => o.a.tipo === 'receita'), o => o.a.valor), aPagar = soma(futuros.filter(o => o.a.tipo === 'despesa'), o => o.a.valor);
  const listaParcelas = parcelasFuturas().porMes[m] || [];
  const parcelas = soma(listaParcelas, x => x.valor);
  // Rotina: categorias que aparecem em todos os últimos meses completos (até 6) → valor típico − o que já foi neste mês.
  const fora = lerForaDiaADia();
  const entraRotina = x => x.tipo === 'despesa' && contaNoSaldo(x) && !x.fixo && !x.agendaId && !x.parcelas && !x.foraPrevisao &&
    !/\(\d{1,2}\/\d{1,2}\)\s*$/.test(x.desc || '') && x.categoria !== 'Cartão de crédito';
  const mesesBase = [1, 2, 3, 4, 5, 6].map(k => mesDesloc(m, -k)).filter(mm => db.lancamentos.some(x => x.data.startsWith(mm)));
  const confiavel = mesesBase.length >= 3;
  const base = db.lancamentos.filter(x => entraRotina(x) && mesesBase.some(mm => x.data.startsWith(mm)));
  const doMes = db.lancamentos.filter(x => entraRotina(x) && x.data.startsWith(m));
  const mediana = xs => { const v = xs.slice().sort((p, q) => p - q), k = Math.floor(v.length / 2); return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2; };
  const porCat = Object.create(null);   // categoria "__proto__" não mexe no objeto
  base.forEach(x => { const c = porCat[x.categoria] = porCat[x.categoria] || {}; c[x.data.slice(0, 7)] = (c[x.data.slice(0, 7)] || 0) + x.valor; });
  const rotina = [], avulsas = [];
  Object.entries(porCat).forEach(([c, meses]) => {
    const vezes = mesesBase.filter(mm => meses[mm] > 0).length;
    const tipico = mediana(mesesBase.map(mm => meses[mm] || 0));
    const jaFoi = soma(doMes.filter(x => x.categoria === c), x => x.valor);
    const item = { categoria: c, vezes, tipico, jaFoi, falta: Math.max(0, tipico - jaFoi), media: soma(Object.values(meses), v => v) / mesesBase.length };
    (confiavel && vezes === mesesBase.length && !fora.includes(c) ? rotina : avulsas).push(item);
  });
  rotina.sort((p, q) => q.falta - p.falta || q.tipico - p.tipico);
  avulsas.sort((p, q) => q.media - p.media);
  const diaADia = confiavel ? soma(rotina, x => x.falta) : 0;
  const previsto = agora + aReceber - aPagar - parcelas - diaADia;
  return { agora, receitasMes, despesasMes, aReceber, aPagar, parcelas, diaADia, diasRest, previsto, confiavel, mesesBase,
    rotina, avulsas, base, fora, futuros, listaParcelas, lancMesLista: l };
}

function cartaoPrevisao() {
  if (ui.mes !== mesAtual()) return '';
  const p = previsaoMes();
  const linha = (tipo, rot, v, sinal) => v ? `<button class="pl-linha pl-sub prev-linha" data-a="prevDetalhe" data-v="${tipo}" title="Ver o detalhe">
    <span>${rot}</span><b class="${sinal === '+' ? 'pos' : ''}">${sinal}${din(Math.abs(v))}</b>${IC.seta}</button>` : '';
  return `<div class="card prev-card">
    <h2>📈 Previsão para o fim do mês</h2>
    <div class="prev-valor ${p.previsto < 0 ? 'neg' : ''}">${din(p.previsto)}</div>
    <p class="muted small" style="margin:0 0 8px">${p.previsto < 0 ? 'Nesse ritmo o mês fecha no vermelho.' : 'Se continuar no ritmo de agora.'} Toque numa linha para ver o detalhe.</p>
    <button class="pl-linha pl-sub prev-linha" data-a="prevDetalhe" data-v="saldo"><span>Saldo do mês até hoje</span><b>${din(p.agora)}</b>${IC.seta}</button>
    ${linha('receber', 'A receber (agendado)', p.aReceber, '+')}
    ${linha('pagar', 'A pagar (agendado)', p.aPagar, '−')}
    ${linha('parcelas', 'Parcelas que ainda caem no mês', p.parcelas, '−')}
    ${p.confiavel ? (p.diaADia ? linha('dia', 'Gastos de rotina que ainda faltam', p.diaADia, '−')
        : '<button class="pl-linha pl-sub prev-linha" data-a="prevDetalhe" data-v="dia"><span>Gastos de rotina: já foram este mês</span><b>R$ 0,00</b>' + IC.seta + '</button>')
      : `<p class="muted small" style="margin:6px 0 0">Com 3 meses de lançamentos eu estimo também os gastos de rotina que ainda faltam.</p>`}
  </div>`;
}

/* ---------- detalhe de cada linha da previsão ---------- */
function modalPrevisao(tipo) {
  const p = previsaoMes();
  const linhaLanc = x => `<div class="pl-linha pl-sub"><span>${esc(x.desc)}<small>${fmtData(x.data)} · ${esc(x.categoria)}</small></span><b class="${x.tipo === 'receita' ? 'pos' : ''}">${x.tipo === 'receita' ? '+' : '−'}${din(x.valor)}</b></div>`;
  const porCategoria = lista => {
    const g = Object.create(null);
    lista.forEach(x => { const c = g[x.categoria] = g[x.categoria] || { v: 0, n: 0 }; c.v += x.valor; c.n++; });
    return Object.entries(g).sort((a, b) => b[1].v - a[1].v);
  };
  const fechar = '<button type="button" class="btn" data-a="fecharModal">Fechar</button>';
  let corpo = '';
  if (tipo === 'saldo') {
    const desp = p.lancMesLista.filter(x => x.tipo === 'despesa'), rec = p.lancMesLista.filter(x => x.tipo === 'receita');
    corpo = `<h2>Saldo de ${nomeMes(mesAtual())} até hoje</h2>
      <div class="pl-linha"><span>Receitas<small>${rec.length} lançamento${rec.length === 1 ? '' : 's'}</small></span><b class="pos">+${din(p.receitasMes)}</b></div>
      <div class="pl-linha"><span>Despesas<small>${desp.length} lançamento${desp.length === 1 ? '' : 's'}</small></span><b>−${din(p.despesasMes)}</b></div>
      ${desp.length ? `<span class="rotulo" style="margin-top:12px">Despesas por categoria</span>${porCategoria(desp).map(([c, x]) => `<div class="pl-linha pl-sub"><span>${iconeCat(c, 'despesa')} ${esc(c)}<small>${x.n}x</small></span><b>${din(x.v)}</b></div>`).join('')}` : ''}
      <p class="muted small">Transferências entre contas não entram.</p>
      <div class="modal-acoes">${fechar}<button class="btn pri" data-a="prevIrExtrato">Ver o extrato do mês</button></div>`;
  } else if (tipo === 'pagar' || tipo === 'receber') {
    const lista = p.futuros.filter(o => o.a.tipo === (tipo === 'pagar' ? 'despesa' : 'receita')).sort((a, b) => a.data.localeCompare(b.data));
    corpo = `<h2>${tipo === 'pagar' ? 'A pagar' : 'A receber'} em ${nomeMes(mesAtual())}</h2>
      <p class="muted" style="margin-top:-6px">Agendados que ainda não foram confirmados.</p>
      ${lista.map(o => `<div class="pl-linha pl-sub"><span>${esc(o.a.desc)}<small>${rotuloVencimento(o.data)} · ${esc(o.a.categoria)}${o.a.repete !== 'nao' ? ' · 🔁' : ''}</small></span><b>${din(o.a.valor)}</b></div>`).join('')}
      <div class="pl-linha total"><span>Total</span><b>${din(soma(lista, o => o.a.valor))}</b></div>
      <div class="modal-acoes">${fechar}<button class="btn pri" data-a="prevIrAgenda">Abrir Lançamentos futuros</button></div>`;
  } else if (tipo === 'parcelas') {
    corpo = `<h2>Parcelas de ${nomeMes(mesAtual())}</h2>
      <p class="muted" style="margin-top:-6px">Compras parceladas no cartão que ainda vão cair este mês (pela última parcela lançada de cada uma).</p>
      ${p.listaParcelas.map(x => `<div class="pl-linha pl-sub"><span>${esc(x.nome)}<small>parcela ${x.parcelaDoMes} de ${x.tot}</small></span><b>${din(x.valor)}</b></div>`).join('')}
      <div class="pl-linha total"><span>Total</span><b>${din(p.parcelas)}</b></div>
      <div class="modal-acoes">${fechar}</div>`;
  } else {
    const nMeses = p.mesesBase.length;
    // Os já marcados "fora da rotina" continuam na lista (para dar para desmarcar), depois os maiores das categorias de rotina.
    const periodo = x => p.mesesBase.some(mm => x.data.startsWith(mm)) || x.data.startsWith(mesAtual());
    const marcados = db.lancamentos.filter(x => x.foraPrevisao && periodo(x)).sort((a, b) => b.valor - a.valor);
    const maiores = marcados.concat(p.base.filter(x => p.rotina.some(r => r.categoria === x.categoria)).sort((a, b) => b.valor - a.valor)
      .slice(0, Math.max(0, 10 - marcados.length)));
    const linhaCat = (r, marcada) => `<label class="prev-cat"><input type="checkbox" data-c="prevCat" data-v="${esc(r.categoria)}" ${marcada ? 'checked' : ''}>
      <span>${iconeCat(r.categoria, 'despesa')} ${esc(r.categoria)}<small>${marcada ? `típico ${din(r.tipico)}/mês · já foi ${din(r.jaFoi)} este mês`
        : `apareceu em ${r.vezes} de ${nMeses} meses · média ${din(r.media)}/mês`}</small></span>
      <b>${marcada ? (r.falta ? '−' + din(r.falta) : '✓') : ''}</b></label>`;
    corpo = `<h2>Gastos de rotina</h2>
      <p class="muted" style="margin-top:-6px">Entram as categorias que aparecem <b>todo mês</b> nos últimos ${nMeses} meses (${nomeMes(p.mesesBase[nMeses - 1])} a ${nomeMes(p.mesesBase[0])}).
        Para cada uma: o valor típico do mês (mediana) menos o que <b>já foi gasto nela este mês</b>, na conta e no cartão. Fixos, agendados, parcelas e fatura ficam de fora.</p>
      <span class="rotulo">Rotina (desmarque o que não quiser prever)</span>
      <div class="prev-cats">${p.rotina.map(r => linhaCat(r, true)).join('') || '<p class="muted small">Nenhuma categoria aparece em todos os meses.</p>'}</div>
      <div class="pl-linha total"><span>Ainda faltam este mês</span><b>${din(p.diaADia)}</b></div>
      ${p.avulsas.length ? `<details style="margin-top:10px"><summary class="muted small">Não entram (${p.avulsas.length}): não aparecem todo mês ou você desmarcou</summary>
        <div class="prev-cats">${p.avulsas.map(r => linhaCat(r, false)).join('')}</div>
        <p class="muted small" style="margin:6px 0 0">Marcar uma categoria daqui faz ela contar de novo, se ela aparecer todo mês.</p></details>` : ''}
      ${maiores.length ? `<span class="rotulo" style="margin-top:14px">Maiores gastos nessas categorias${marcados.length ? ` (e os ${marcados.length} marcados)` : ''}</span>
        <p class="muted small" style="margin:0 0 6px">Algum foi fora da rotina (viagem, presente, conserto)? Marque e ele sai da conta do valor típico.</p>
        <div class="prev-cats">${maiores.map(x => `<label class="prev-cat"><input type="checkbox" data-c="prevFora" data-v="${esc(x.id)}" ${x.foraPrevisao ? 'checked' : ''}>
          <span>${esc(x.desc)}<small>${fmtData(x.data)} · ${esc(x.categoria)}</small></span><b>${din(x.valor)}</b></label>`).join('')}</div>` : ''}
      ${p.base.some(x => x.foraPrevisao) || db.lancamentos.some(x => x.foraPrevisao) ? `<p class="muted small" style="margin-top:8px">${db.lancamentos.filter(x => x.foraPrevisao).length} gasto(s) marcado(s) como fora da rotina. <button class="link" data-a="prevLimparFora">Desmarcar todos</button></p>` : ''}
      <div class="modal-acoes">${fechar}</div>`;
  }
  abrirModal(corpo);
}
// Marcações do detalhe do "dia a dia" (chamado pelo "change" geral do app).
function mudouPrevisao(el) {
  if (el.dataset.c === 'prevCat') {
    const fora = lerForaDiaADia().filter(c => c !== el.dataset.v);
    if (!el.checked) fora.push(el.dataset.v);
    gravarForaDiaADia(fora); return true;
  }
  if (el.dataset.c === 'prevFora') {
    const l = db.lancamentos.find(x => x.id === el.dataset.v); if (!l) return true;
    if (el.checked) l.foraPrevisao = true; else delete l.foraPrevisao;
    return true;
  }
  return false;
}
const acoesPrevisao = {
  prevDetalhe: v => modalPrevisao(v),
  prevIrExtrato: () => { fecharModal(); ui.aba = 'financas'; ui.mes = mesAtual(); ui.busca = ''; },
  prevIrAgenda: () => { fecharModal(); ui.aba = 'agenda'; },
  prevLimparFora: () => { db.lancamentos.forEach(x => { delete x.foraPrevisao; }); salvar(); render(); modalPrevisao('dia'); },
};

/* ---------- planos: quanto guardar neste mês ---------- */
function metaDoMes(p) {
  const meta = metaDe(p), meses = mesesAte(p.dataAlvo);
  if (!meta || meses === null || meses < 0) return null;
  const m = mesAtual();
  const esteMes = soma(p.aportes.filter(x => (x.data || '').startsWith(m)), x => x.valor);
  const antes = guardado(p) - esteMes, falta = meta - antes;
  if (falta <= 0) return null;
  const alvo = falta / Math.max(1, meses);
  return { alvo, esteMes, falta: Math.max(0, alvo - esteMes) };
}
function linhaMetaDoMes(p) {
  const r = metaDoMes(p); if (!r) return '';
  const pct = Math.min(100, Math.max(0, r.esteMes / r.alvo * 100));
  return `<div class="meta-mes"><span>Este mês: <b>${din(r.esteMes)}</b> de ${din(r.alvo)}</span><div class="pl-barra"><i style="width:${pct.toFixed(0)}%"></i></div></div>`;
}

/* ---------- resumo da semana (vai para a ponte; o Telegram manda no domingo à noite) ---------- */
function resumoSemana() {
  const ate = hoje(), de = somaDias(ate, -6);
  const gasto = (ini, fim) => db.lancamentos.filter(x => x.tipo === 'despesa' && contaNoSaldo(x) && x.categoria !== 'Cartão de crédito' && x.data >= ini && x.data <= fim);
  const semana = gasto(de, ate);
  const anteriores = [1, 2, 3, 4].map(k => soma(gasto(somaDias(de, -7 * k), somaDias(ate, -7 * k)), x => x.valor));
  const porCat = Object.create(null);   // categoria "__proto__" não mexe no objeto
  semana.forEach(x => { porCat[x.categoria] = (porCat[x.categoria] || 0) + x.valor; });
  const r2 = v => Math.round(v * 100) / 100;
  return {
    ate, total: r2(soma(semana, x => x.valor)), media: r2(soma(anteriores, x => x) / 4),
    cats: Object.entries(porCat).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([nome, v]) => ({ nome, valor: r2(v) })),
    maiores: semana.slice().sort((a, b) => b.valor - a.valor).slice(0, 3).map(x => ({ desc: x.desc, valor: x.valor })),
    previsto: r2(previsaoMes().previsto),
    planos: db.planos.map(p => ({ nome: p.nome, r: metaDoMes(p) })).filter(x => x.r && x.r.falta > 0.009).map(x => ({ nome: x.nome, falta: r2(x.r.falta) })),
  };
}
