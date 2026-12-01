/* ---------- 📈 Previsão do fim do mês, metas mensais dos planos e resumo da semana ----------
   Tudo calculado no aparelho, com os dados do app (sem IA, sem custo).
   - previsaoMes(): saldo do mês até hoje + agendados ainda não confirmados do mês (a receber − a pagar) − parcelas do cartão
     que ainda vão cair no mês − gasto do dia a dia (média diária dos últimos até 90 dias, sem fixos/agendados/parcelas/fatura)
     × dias que faltam. Precisa de pelo menos 14 dias de histórico para estimar o dia a dia.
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
  // Dia a dia: despesas "soltas" (não fixas, não agendadas, não parceladas, sem fatura, fora das categorias/gastos marcados).
  const ontem = somaDias(hoje(), -1), desde = somaDias(hoje(), -90), fora = lerForaDiaADia();
  const datas = db.lancamentos.map(x => x.data).filter(d => d <= ontem).sort();
  const inicio = datas[0] && datas[0] > desde ? datas[0] : desde;
  const diasBase = datas.length ? diasEntre(inicio, ontem) + 1 : 0;
  const candidatas = db.lancamentos.filter(x => x.tipo === 'despesa' && contaNoSaldo(x) && x.data >= inicio && x.data <= ontem &&
    !x.fixo && !x.agendaId && !x.parcelas && !/\(\d{1,2}\/\d{1,2}\)\s*$/.test(x.desc || '') && x.categoria !== 'Cartão de crédito');
  const soltas = candidatas.filter(x => !x.foraPrevisao && !fora.includes(x.categoria));
  const confiavel = diasBase >= 14;
  const diaria = confiavel ? soma(soltas, x => x.valor) / diasBase : 0;
  const previsto = agora + aReceber - aPagar - parcelas - diaria * diasRest;
  return { agora, receitasMes, despesasMes, aReceber, aPagar, parcelas, diaria, diasRest, previsto, confiavel, diasBase,
    futuros, listaParcelas, soltas, candidatas, inicio, ontem, fora, lancMesLista: l };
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
    ${p.confiavel ? linha('dia', `Dia a dia: ~${din(p.diaria)}/dia × ${p.diasRest} dia${p.diasRest === 1 ? '' : 's'}`, p.diaria * p.diasRest, '−')
      : `<p class="muted small" style="margin:6px 0 0">Com mais uns dias de lançamentos eu estimo também o gasto do dia a dia.</p>`}
  </div>`;
}

/* ---------- detalhe de cada linha da previsão ---------- */
function modalPrevisao(tipo) {
  const p = previsaoMes();
  const linhaLanc = x => `<div class="pl-linha pl-sub"><span>${esc(x.desc)}<small>${fmtData(x.data)} · ${esc(x.categoria)}</small></span><b class="${x.tipo === 'receita' ? 'pos' : ''}">${x.tipo === 'receita' ? '+' : '−'}${din(x.valor)}</b></div>`;
  const porCategoria = lista => {
    const g = {};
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
    const cats = porCategoria(p.candidatas);
    const maiores = p.candidatas.filter(x => !p.fora.includes(x.categoria)).sort((a, b) => b.valor - a.valor).slice(0, 12);
    corpo = `<h2>Gasto do dia a dia</h2>
      <p class="muted" style="margin-top:-6px">Média de <b>${din(p.diaria)}/dia</b>: gastos de ${fmtData(p.inicio)} a ${fmtData(p.ontem)} (${p.diasBase} dias) ÷ ${p.diasBase}.
        Ficam de fora: lançamentos fixos, agendados, parcelas e pagamento de fatura.</p>
      <span class="rotulo">Categorias que contam (desmarque o que não é do dia a dia)</span>
      <div class="prev-cats">${cats.map(([c, x]) => `<label class="prev-cat"><input type="checkbox" data-c="prevCat" data-v="${esc(c)}" ${p.fora.includes(c) ? '' : 'checked'}>
        <span>${iconeCat(c, 'despesa')} ${esc(c)}<small>${x.n}x · ~${din(x.v / Math.max(1, p.diasBase))}/dia</small></span><b>${din(x.v)}</b></label>`).join('')}</div>
      ${maiores.length ? `<span class="rotulo" style="margin-top:14px">Maiores gastos que entram na média</span>
        <p class="muted small" style="margin:0 0 6px">Foi algo fora da rotina (viagem, presente, conserto)? Marque e ele deixa de contar.</p>
        <div class="prev-cats">${maiores.map(x => `<label class="prev-cat"><input type="checkbox" data-c="prevFora" data-v="${esc(x.id)}" ${x.foraPrevisao ? 'checked' : ''}>
          <span>${esc(x.desc)}<small>${fmtData(x.data)} · ${esc(x.categoria)}</small></span><b>${din(x.valor)}</b></label>`).join('')}</div>` : ''}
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
  const porCat = {};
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
