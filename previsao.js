/* ---------- 📈 Previsão do fim do mês, metas mensais dos planos e resumo da semana ----------
   Tudo calculado no aparelho, com os dados do app (sem IA, sem custo).
   - previsaoMes(): saldo do mês até hoje + agendados ainda não confirmados do mês (a receber − a pagar) − parcelas do cartão
     que ainda vão cair no mês − gasto do dia a dia (média diária dos últimos até 90 dias, sem fixos/agendados/parcelas/fatura)
     × dias que faltam. Precisa de pelo menos 14 dias de histórico para estimar o dia a dia.
   - metaDoMes(p): quanto guardar neste mês para o plano chegar na meta na data (falta no começo do mês ÷ meses) e quanto já foi.
   - resumoSemana(): vai junto com as tarefas para a ponte (acao "tarefas"); no domingo à noite a ponte manda no Telegram. */

function previsaoMes() {
  const m = mesAtual(), [a, mm] = m.split('-').map(Number);
  const diasNoMes = new Date(a, mm, 0).getDate(), diasRest = diasNoMes - +hoje().slice(8);
  const l = lancMes(m).filter(contaNoSaldo);
  const agora = soma(l.filter(x => x.tipo === 'receita'), x => x.valor) - soma(l.filter(x => x.tipo === 'despesa'), x => x.valor);
  const futuros = pendentesNoMes(m);
  const aReceber = soma(futuros.filter(o => o.a.tipo === 'receita'), o => o.a.valor), aPagar = soma(futuros.filter(o => o.a.tipo === 'despesa'), o => o.a.valor);
  const parcelas = soma(parcelasFuturas().porMes[m] || [], x => x.valor);
  // Dia a dia: despesas "soltas" (não fixas, não agendadas, não parceladas, sem pagamento de fatura).
  const ontem = somaDias(hoje(), -1), desde = somaDias(hoje(), -90);
  const datas = db.lancamentos.map(x => x.data).filter(d => d <= ontem).sort();
  const inicio = datas[0] && datas[0] > desde ? datas[0] : desde;
  const diasBase = datas.length ? diasEntre(inicio, ontem) + 1 : 0;
  const soltas = db.lancamentos.filter(x => x.tipo === 'despesa' && contaNoSaldo(x) && x.data >= inicio && x.data <= ontem &&
    !x.fixo && !x.agendaId && !x.parcelas && !/\(\d{1,2}\/\d{1,2}\)\s*$/.test(x.desc || '') && x.categoria !== 'Cartão de crédito');
  const confiavel = diasBase >= 14;
  const diaria = confiavel ? soma(soltas, x => x.valor) / diasBase : 0;
  const previsto = agora + aReceber - aPagar - parcelas - diaria * diasRest;
  return { agora, aReceber, aPagar, parcelas, diaria, diasRest, previsto, confiavel, diasBase };
}

function cartaoPrevisao() {
  if (ui.mes !== mesAtual()) return '';
  const p = previsaoMes();
  const linha = (rot, v, sinal) => v ? `<div class="pl-linha pl-sub"><span>${rot}</span><b class="${sinal === '+' ? 'pos' : ''}">${sinal}${din(Math.abs(v))}</b></div>` : '';
  return `<div class="card prev-card">
    <h2>📈 Previsão para o fim do mês</h2>
    <div class="prev-valor ${p.previsto < 0 ? 'neg' : ''}">${din(p.previsto)}</div>
    <p class="muted small" style="margin:0 0 8px">${p.previsto < 0 ? 'Nesse ritmo o mês fecha no vermelho.' : 'Se continuar no ritmo de agora.'}</p>
    <div class="pl-linha pl-sub"><span>Saldo do mês até hoje</span><b>${din(p.agora)}</b></div>
    ${linha('A receber (agendado)', p.aReceber, '+')}
    ${linha('A pagar (agendado)', p.aPagar, '−')}
    ${linha('Parcelas que ainda caem no mês', p.parcelas, '−')}
    ${p.confiavel ? linha(`Dia a dia: ~${din(p.diaria)}/dia × ${p.diasRest} dia${p.diasRest === 1 ? '' : 's'}`, p.diaria * p.diasRest, '−')
      : `<p class="muted small" style="margin:6px 0 0">Com mais uns dias de lançamentos eu estimo também o gasto do dia a dia.</p>`}
  </div>`;
}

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
