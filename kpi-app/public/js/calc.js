// ============================================================================
// calc.js - Todas as regras de negocio / formulas do sistema.
// Nenhuma funcao aqui toca o DOM ou o Supabase, so numeros -> facil de testar.
// ============================================================================

(function () {
/** true se o valor pode ser tratado como numero "preenchido" (nao vazio, nao NaN) */
function isNum(v) {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

function toNum(v) {
  return isNum(v) ? Number(v) : null;
}

/** Tabela 1: Percentual = Realizados / Planejados (0 se Planejados vazio/zero) */
function automationPercentage(planned, realized) {
  const p = toNum(planned);
  const r = toNum(realized);
  if (!p) return 0; // planejado vazio ou zero -> evita divisao por zero
  if (r === null) return 0;
  return r / p;
}

/** Tabela 2: Indice de Resolucao = Resolvidos / Abertos */
function resolutionRate(opened, resolved) {
  const o = toNum(opened);
  const r = toNum(resolved);
  if (!o) {
    // Abertos vazio/zero: se Resolvidos tambem for zero (ou vazio) -> 0%
    // se houver resolvidos sem nada aberto, tratamos como 100% (nao ha erro de divisao)
    return r ? 1 : 0;
  }
  if (r === null) return 0;
  return r / o;
}

/** Tabela 1 (nova coluna): Taxa de Homologacao = Automacoes Homologadas / Realizados */
function homologationRate(realized, homologated) {
  const r = toNum(realized);
  const h = toNum(homologated);
  if (!r) return 0; // sem realizados -> evita divisao por zero
  if (h === null) return 0;
  return Math.min(h / r, 1); // nunca pode passar de 100%
}

/** true se a linha deve entrar nos calculos: precisa estar marcada como "incluir" (padrao: sim, para compatibilidade com dados antigos sem esse campo) */
function isRowActive(r) {
  return r.active !== false;
}

/** Retorna somente as linhas MARCADAS ("incluir no calculo") e com o campo "realized" preenchido */
function filledAutomationRows(rows, requirePlanned = false) {
  return rows.filter((r) => isRowActive(r) && isNum(r.realized) && (!requirePlanned || isNum(r.planned)));
}

/** Linhas da Tabela 3 (squad) que tem algum dado de bug preenchido, ordenadas por Data Fim */
function filledSquadBugRows(squadRows) {
  return (squadRows || [])
    .filter((r) => isRowActive(r) && r.endDate && (isNum(r.bugsOpened) || isNum(r.bugsResolved) || isNum(r.bugsCancelled)))
    .slice()
    .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
}

// ---------------------------------------------------------------------------
// KPI 7 - Taxa Automacao Homologadas (mensal)
// Automacoes Homologadas / Realizados do ultimo mes preenchido
// ---------------------------------------------------------------------------
function kpi7MonthlyHomologationRate(automationRows) {
  const filled = filledAutomationRows(automationRows);
  if (filled.length === 0) return null;
  const last = filled[filled.length - 1];
  return homologationRate(last.realized, last.homologated);
}

/** Agregado (todos os meses preenchidos) para o card de resumo e o grafico de pizza */
function aggregateHomologation(automationRows) {
  const filled = filledAutomationRows(automationRows);
  const totalRealized = filled.reduce((acc, r) => acc + (toNum(r.realized) || 0), 0);
  const totalHomologated = filled.reduce((acc, r) => acc + (toNum(r.homologated) || 0), 0);
  const rate = totalRealized ? Math.min(totalHomologated / totalRealized, 1) : 0;
  return { totalRealized, totalHomologated, rate };
}

/**
 * Soma de Pontos Planejados e Entregues APENAS nas ultimas N sprints preenchidas
 * (padrao: 2). Substituiu o antigo "aggregateSquad" (que somava o periodo todo).
 * variation = quanto o entregue ficou acima/abaixo do planejado nessas sprints.
 */
function lastSprintsAggregate(squadRows, n = 2) {
  const filled = (squadRows || []).filter((r) => isRowActive(r) && (isNum(r.pointsPlanned) || isNum(r.pointsDelivered)));
  const lastN = filled.slice(Math.max(0, filled.length - n));
  const totalPlanned = lastN.reduce((acc, r) => acc + (toNum(r.pointsPlanned) || 0), 0);
  const totalDelivered = lastN.reduce((acc, r) => acc + (toNum(r.pointsDelivered) || 0), 0);
  const variation = totalPlanned ? (totalDelivered - totalPlanned) / totalPlanned : 0;
  return { totalPlanned, totalDelivered, variation };
}

/** Velocity: media de pontos entregues nas ultimas N sprints preenchidas (padrao: 2) */
function velocity(squadRows, n = 2) {
  const filled = (squadRows || []).filter((r) => isRowActive(r) && (isNum(r.pointsPlanned) || isNum(r.pointsDelivered)));
  const lastN = filled.slice(Math.max(0, filled.length - n));
  if (!lastN.length) return null;
  const sum = lastN.reduce((acc, r) => acc + (toNum(r.pointsDelivered) || 0), 0);
  return sum / lastN.length;
}

// ---------------------------------------------------------------------------
// FILTRO DE SPRINTS (Agilidade)
// Mesmas regras dos cards de Agilidade, mas aplicadas no intervalo escolhido
// (Sprint Inicio ate Sprint Fim, inclusive) em vez das "2 ultimas sprints".
// Nenhuma regra existente foi alterada: sem filtro, o app continua usando
// lastSprintsAggregate / velocity / bugsRatePerSprint normalmente.
// ---------------------------------------------------------------------------
/** Sprints que podem ser escolhidas no filtro: ativas e com pontos preenchidos (mesmo criterio dos cards) */
function selectableSprints(squadRows) {
  return (squadRows || []).filter((r) => isRowActive(r) && (isNum(r.pointsPlanned) || isNum(r.pointsDelivered)));
}

/**
 * Sprints entre startId e endId (inclusive), na ordem cadastrada.
 * Retorna null se alguma das sprints nao existir ou se a Fim vier antes do Inicio.
 */
function sprintRange(squadRows, startId, endId) {
  const list = selectableSprints(squadRows);
  const i = list.findIndex((r) => String(r.id) === String(startId));
  const j = list.findIndex((r) => String(r.id) === String(endId));
  if (i < 0 || j < 0 || j < i) return null;
  return list.slice(i, j + 1);
}

/**
 * Indicadores de Agilidade no intervalo selecionado:
 *  - Pontos Planejados / Entregues = soma das sprints do intervalo
 *  - % de Entrega = Entregues / Planejados
 *  - Velocity = media de pontos entregues das sprints do intervalo
 *  - Taxa de Bugs = (soma Bugs Abertos / soma Pontos Entregues) * 100
 */
function sprintRangeMetrics(squadRows, startId, endId) {
  const rows = sprintRange(squadRows, startId, endId);
  if (!rows || !rows.length) return null;
  const totalPlanned = rows.reduce((acc, r) => acc + (toNum(r.pointsPlanned) || 0), 0);
  const totalDelivered = rows.reduce((acc, r) => acc + (toNum(r.pointsDelivered) || 0), 0);
  const variation = totalPlanned ? (totalDelivered - totalPlanned) / totalPlanned : 0;
  const vel = totalDelivered / rows.length;
  const bugsOpened = rows.reduce((acc, r) => acc + (toNum(r.bugsOpened) || 0), 0);
  const rate = totalDelivered ? (bugsOpened / totalDelivered) * 100 : null;
  return {
    rows,
    count: rows.length,
    totalPlanned,
    totalDelivered,
    variation,
    velocity: vel,
    bugsRate: { bugsOpened, pointsDelivered: totalDelivered, rate },
  };
}

// ---------------------------------------------------------------------------
// KPI 5 - Taxa de solucao mensal de bugs
// Resolvidos / Abertos da sprint mais recente (por Data Fim) com dado de bug
// preenchido na Tabela 3 (max 100%)
// ---------------------------------------------------------------------------
/**
 * Taxa de Bugs Aberto por Sprint = (Bugs Abertos / Pontos Entregues) * 100,
 * usando a sprint mais recente (por Data Fim) que tenha Pontos Entregues.
 */
function bugsRatePerSprint(squadRows) {
  const filled = (squadRows || [])
    .filter((r) => isRowActive(r) && r.endDate && isNum(r.pointsDelivered))
    .slice()
    .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
  if (!filled.length) return null;
  const last = filled[filled.length - 1];
  const pointsDelivered = toNum(last.pointsDelivered) || 0;
  const bugsOpened = toNum(last.bugsOpened) || 0;
  const rate = pointsDelivered ? (bugsOpened / pointsDelivered) * 100 : null;
  return { bugsOpened, pointsDelivered, rate };
}

// ---------------------------------------------------------------------------
// KPI 5 - Taxa de Abertura de Bugs por Sprint
// Quantidade de bugs abertos na sprint mais recente + variacao percentual
// (maior ou menor) em relacao a sprint anterior.
// ---------------------------------------------------------------------------
function kpi5BugsOpenedTrend(squadRows) {
  const filled = filledSquadBugRows(squadRows);
  if (filled.length === 0) return null;
  const last = filled[filled.length - 1];
  const opened = toNum(last.bugsOpened) || 0;
  if (filled.length < 2) return { opened, delta: null, pct: null };
  const prev = filled[filled.length - 2];
  const prevOpened = toNum(prev.bugsOpened) || 0;
  const delta = opened - prevOpened;
  const pct = prevOpened ? delta / prevOpened : null;
  return { opened, delta, pct };
}

// ---------------------------------------------------------------------------
// KPI 8 - Taxa Geral de Resolucao de Bugs
// Soma de TODOS os bugs abertos e TODOS os bugs resolvidos cadastrados na
// Tabela 3 (todas as sprints) - visao geral, nao apenas das ultimas sprints.
// ---------------------------------------------------------------------------
function bugsGeneralResolutionRate(squadRows) {
  const filled = filledSquadBugRows(squadRows);
  if (filled.length === 0) return null;
  const totalOpened = filled.reduce((acc, r) => acc + (toNum(r.bugsOpened) || 0), 0);
  const totalResolved = filled.reduce((acc, r) => acc + (toNum(r.bugsResolved) || 0), 0);
  const totalCancelled = filled.reduce((acc, r) => acc + (toNum(r.bugsCancelled) || 0), 0);
  const rate = totalOpened ? Math.min(totalResolved / totalOpened, 1) : (totalResolved ? 1 : 0);
  return { totalOpened, totalResolved, totalCancelled, rate };
}

// ---------------------------------------------------------------------------
// KPI 1 - Crescimento mensal da automacao
// Retorna a diferenca absoluta (quantidade) E o percentual de crescimento
// referente ao mes anterior. Ex: Jan=5, Fev=20 -> delta=+15, pct=+300%
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// KPI 1 - Crescimento Mensal da Automacao
// Compara Mes Atual x Mes Anterior diretamente:
//   Percentual = ((MesAtual - MesAnterior) / MesAnterior) * 100
// Ex: 487 -> 490 = +3 (+0,62%). NAO combina duas diferencas (isso gerava
// percentuais absurdos como -99,4% quando a diferenca do mes anterior era
// pequena e a variacao seguinte parecia enorme em termos relativos).
// ---------------------------------------------------------------------------
function kpi1MonthlyDelta(automationRows) {
  const filled = filledAutomationRows(automationRows);
  if (filled.length < 2) return null;

  // Producao real de cada mes = diferenca entre o Realizado (acumulado) do mes
  // e o Realizado (acumulado) do mes anterior a ele (mesma logica usada no
  // grafico, ver automationDeltaSeries).
  const productions = [];
  let baseline = null;
  filled.forEach((r) => {
    const cumulative = toNum(r.realized);
    if (cumulative === null) return;
    productions.push(baseline === null ? cumulative : cumulative - baseline);
    baseline = cumulative;
  });

  if (productions.length < 2) return null;

  const lastProduction = productions[productions.length - 1]; // quanto foi produzido no mes atual
  const prevProduction = productions[productions.length - 2]; // quanto foi produzido no mes anterior

  // "delta" e a QUANTIDADE produzida no mes atual (ex: "+2 automacoes criadas"),
  // NAO a diferenca entre as duas producoes. O percentual, sim, compara a
  // producao do mes atual com a do mes anterior (ex: "60% menor").
  const delta = lastProduction;
  const pct = prevProduction ? (lastProduction - prevProduction) / prevProduction : null;
  return { delta, pct };
}

/**
 * Dados de EXIBICAO do card KPI1 (nao altera kpi1MonthlyDelta):
 *  - created: automacoes criadas no mes (mesmo valor de kpi1MonthlyDelta().delta)
 *  - prevCreated: automacoes criadas no mes anterior
 *  - plannedMonth: planejado do mes (diferenca do Planejado acumulado, mesma
 *    logica de automationDeltaSeries) - null se o planejado nao foi preenchido
 *  - pct: o mesmo percentual de kpi1MonthlyDelta (mostrado so no tooltip)
 */
function kpi1Display(automationRows) {
  const rows = automationRows || [];
  const k1 = kpi1MonthlyDelta(rows);
  if (!k1) return null;
  const filled = filledAutomationRows(rows);
  const productions = [];
  let baseline = null;
  filled.forEach((r) => {
    const cumulative = toNum(r.realized);
    if (cumulative === null) return;
    productions.push(baseline === null ? cumulative : cumulative - baseline);
    baseline = cumulative;
  });
  const last = filled[filled.length - 1];
  const plannedSeries = automationDeltaSeries(rows, 'planned');
  const idx = rows.indexOf(last);
  const plannedMonth = idx >= 0 ? plannedSeries[idx] : null;
  return {
    month: last.month,
    created: k1.delta,
    prevCreated: productions.length >= 2 ? productions[productions.length - 2] : null,
    plannedMonth: plannedMonth === undefined ? null : plannedMonth,
    pct: k1.pct,
  };
}

// ---------------------------------------------------------------------------
// KPI 2 - Crescimento trimestral da automacao (crescimento composto por periodo)
// ((Ultimo Realizado / Primeiro Realizado) ^ (1 / (qtd periodos - 1))) - 1
// ---------------------------------------------------------------------------
function kpi2QuarterlyGrowth(automationRows) {
  const filled = filledAutomationRows(automationRows);
  if (filled.length < 2) return null;
  const first = toNum(filled[0].realized);
  const last = toNum(filled[filled.length - 1].realized);
  const periods = filled.length;
  if (!first || periods - 1 === 0) return null;
  return Math.pow(last / first, 1 / (periods - 1)) - 1;
}

/**
 * Totais "GERAIS": como Planejados/Realizados/Homologadas na Tabela 1 sao
 * valores ACUMULADOS (o numero ja inclui tudo até aquele mes), o total
 * verdadeiro e simplesmente o valor do MES MAIS RECENTE preenchido - nao a
 * soma de todos os meses (que contaria tudo em duplicidade).
 */
function lastCumulativeTotals(automationRows) {
  const filled = filledAutomationRows(automationRows);
  if (!filled.length) return { planned: 0, realized: 0, homologated: 0 };
  const last = filled[filled.length - 1];
  return {
    planned: toNum(last.planned) || 0,
    realized: toNum(last.realized) || 0,
    homologated: toNum(last.homologated) || 0,
  };
}

/**
 * Serie de DIFERENCAS mes a mes para um campo acumulado (planned/realized).
 * Ex: Jun=6 (primeiro mes, delta=6), Jul=13 (delta=13-6=7).
 * Meses inativos ou vazios retornam null (sem dado) e nao alteram a base de comparacao.
 */
function automationDeltaSeries(automationRows, field) {
  let baseline = 0;
  let baselineSet = false;
  return (automationRows || []).map((r) => {
    if (!isRowActive(r) || !isNum(r[field])) return null;
    const current = toNum(r[field]);
    const delta = baselineSet ? current - baseline : current;
    baseline = current;
    baselineSet = true;
    return delta;
  });
}

// ---------------------------------------------------------------------------
// KPI 3 - Eficiencia vs planejamento mensal (GERAL)
// Como Planejados/Realizados sao acumulados, a eficiencia do mes precisa ser
// calculada com a DIFERENCA entre o mes atual e o anterior, nao com os
// valores acumulados brutos.
// Ex: Planejado 6->13 (delta 7), Realizado 5->6 (delta 1) => eficiencia = 1/7
// ---------------------------------------------------------------------------
/**
 * KPI "Eficiencia vs Planejamento Mensal"
 * Regras:
 *  1) Eficiencia Atual = Realizado do mes atual / Planejado do mes atual
 *  2) Eficiencia Mes Anterior = Realizado do mes anterior / Planejado do mes anterior
 *  3) Variacao = (EficienciaAtual - EficienciaAnterior) / EficienciaAnterior
 * IMPORTANTE: "Variacao" e uma variacao percentual (quanto a eficiencia mudou
 * em termos relativos), NAO a diferenca em pontos percentuais, e NAO a razao
 * entre as diferencas brutas de Realizado/Planejado (essa ultima e o que
 * causava resultados absurdos como 1800%, explicado no changelog/README).
 */
function kpi3EfficiencyVariation(automationRows) {
  const filled = filledAutomationRows(automationRows, true);
  if (filled.length < 2) return null;
  const last = filled[filled.length - 1];
  const prev = filled[filled.length - 2];
  if (!toNum(last.planned) || !toNum(prev.planned)) return null; // planejado zero -> eficiencia indefinida

  const current = automationPercentage(last.planned, last.realized); // fracao, ex: 0.4127
  const previous = automationPercentage(prev.planned, prev.realized); // fracao, ex: 0.3617
  if (!previous) return null; // eficiencia do mes anterior era zero -> variacao indefinida (divisao por zero)

  const variation = (current - previous) / previous;
  const status = variation > 0.0005 ? 'Melhorou' : variation < -0.0005 ? 'Piorou' : 'Sem alteração';
  return { current, previous, variation, status };
}

/** Homologacao apenas do ultimo mes preenchido (usado no grafico de pizza "mensal") */
function lastMonthHomologation(automationRows) {
  const filled = filledAutomationRows(automationRows);
  if (filled.length === 0) return null;
  const last = filled[filled.length - 1];
  const realized = toNum(last.realized) || 0;
  const homologated = toNum(last.homologated) || 0;
  const rate = homologationRate(last.realized, last.homologated);
  return { realized, homologated, rate };
}

// ---------------------------------------------------------------------------
// KPI 4 - Eficiencia vs planejamento trimestral
// Compara o ultimo mes preenchido com o mes preenchido "3 posicoes antes"
// (se nao houver 3 meses preenchidos antes, usa o primeiro mes preenchido)
// ---------------------------------------------------------------------------
function kpi4QuarterlyEfficiency(automationRows) {
  const filled = filledAutomationRows(automationRows, true);
  if (filled.length < 2) return null;
  const lastIdx = filled.length - 1;
  const beforeIdx = Math.max(0, lastIdx - 3);
  const last = filled[lastIdx];
  const before = filled[beforeIdx];
  const beforeRealized = toNum(before.realized);
  const beforePlanned = toNum(before.planned);
  if (!beforeRealized || !beforePlanned) return null;
  const varRealized = (toNum(last.realized) - beforeRealized) / beforeRealized;
  const varPlanned = (toNum(last.planned) - beforePlanned) / beforePlanned;
  return varRealized - varPlanned;
}

function kpi4Phrase(result) {
  if (result === null) return 'Dados insuficientes';
  const points = Math.round(result * 100);
  if (points > 0) return `Crescemos ${points} pontos percentuais acima do planejado`;
  if (points < 0) return `Ficamos ${Math.abs(points)} pontos percentuais abaixo do planejado`;
  return 'Crescimento alinhado ao planejamento';
}

// ---------------------------------------------------------------------------

/** Seta de tendencia a partir de um resultado numerico (positivo/negativo/neutro) */
function trend(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return 'neutral';
  if (value > 0.0005) return 'up';
  if (value < -0.0005) return 'down';
  return 'neutral';
}

// ============================================================================
// RESUMO EXECUTIVO
// Monta uma analise curta, em linguagem simples, a partir dos MESMOS dados
// reais do dashboard (nunca inventa numeros). Ordena por data de verdade
// (Data Fim das sprints; ordem de preenchimento dos meses) e nunca assume
// que o ultimo item de um array e o mais recente sem checar.
// ============================================================================

/** Variacao percentual segura: nunca retorna NaN/Infinity, e null se nao for possivel calcular */
function safeVariationPct(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  if (previous === 0) return null; // regra explicita: nao calcular quando o anterior for zero
  const v = ((current - previous) / previous) * 100;
  if (!Number.isFinite(v)) return null;
  return v;
}

function fmtPct1(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
}

/** Sprints da Tabela 3 com algum dado (pontos ou bugs), ordenadas por Data Fim real */
function sortedFilledSquad(squadRows) {
  return (squadRows || [])
    .filter((r) => isRowActive(r) && r.endDate && (isNum(r.pointsPlanned) || isNum(r.pointsDelivered) || isNum(r.bugsOpened) || isNum(r.bugsResolved)))
    .slice()
    .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
}

function buildExecutiveSummary(automationRows, squadRows, options = {}) {
  const months = filledAutomationRows(automationRows);
  const sprints = sortedFilledSquad(squadRows);

  if (months.length === 0 && sprints.length === 0) {
    return { insufficientData: true };
  }

  const lastMonth = months[months.length - 1] || null;
  const prevMonth = months.length >= 2 ? months[months.length - 2] : null;
  const lastSprint = sprints[sprints.length - 1] || null;
  const prevSprint = sprints.length >= 2 ? sprints[sprints.length - 2] : null;

  const noPreviousPeriod = !prevMonth && !prevSprint;

  const periodLabel = [
    lastMonth ? `Mês mais recente: ${lastMonth.month}` : null,
    lastSprint ? `Sprint mais recente: ${lastSprint.sprint || '—'}` : null,
  ].filter(Boolean).join(' · ') || 'Sem período identificado';

  // ------------------------------------------------------------------------
  // Monta os indicadores na ordem de prioridade pedida. Cada indicador so
  // entra na lista se houver dado suficiente para calcula-lo.
  // ------------------------------------------------------------------------
  const indicators = [];

  // 1) Entrega realizada x planejada (ultimas 2 sprints)
  if (lastSprint) {
    const agg = lastSprintsAggregate(squadRows, 2);
    if (agg.totalPlanned) {
      const attainment = (agg.totalDelivered / agg.totalPlanned) * 100;
      const isGood = attainment >= 95;
      indicators.push({
        key: 'entrega',
        kind: isGood ? 'positive' : 'negative',
        text: `Entrega da sprint: ${Math.round(attainment)}% do planejado.`,
        action: 'Revisar o planejamento da próxima sprint para reduzir o desvio.',
      });
    }
  }

  // 2) Bugs abertos x resolvidos (saldo da ultima sprint)
  if (lastSprint && (isNum(lastSprint.bugsOpened) || isNum(lastSprint.bugsResolved))) {
    const opened = toNum(lastSprint.bugsOpened) || 0;
    const resolved = toNum(lastSprint.bugsResolved) || 0;
    const saldo = resolved - opened;
    indicators.push({
      key: 'saldoBugs',
      kind: saldo >= 0 ? 'positive' : 'negative',
      text: `Bugs resolvidos: ${formatIntLocal(resolved)} resolvidos contra ${formatIntLocal(opened)} abertos.`,
      action: 'Priorizar a correção dos bugs abertos mais antigos.',
    });
  }

  // 3) Taxa de bugs (bugs abertos / pontos entregues da sprint mais recente)
  if (lastSprint) {
    const rate = bugsRatePerSprint(squadRows);
    if (rate && rate.rate !== null) {
      const isGood = rate.rate <= 10;
      indicators.push({
        key: 'taxaBugs',
        kind: isGood ? 'positive' : 'negative',
        text: `Taxa de bugs: ${rate.rate.toFixed(1).replace('.', ',')}% dos pontos entregues.`,
        action: 'Analisar a causa dos bugs mais recorrentes antes da próxima sprint.',
      });
    }
  }

  // 4/5) Saude das automacoes (ou Automacoes em manutencao, dependendo da direcao)
  if (lastMonth) {
    const lastHealth = homologationRate(lastMonth.realized, lastMonth.homologated) * 100;
    if (prevMonth) {
      const prevHealth = homologationRate(prevMonth.realized, prevMonth.homologated) * 100;
      const improved = lastHealth >= prevHealth;
      indicators.push({
        key: 'saude',
        kind: improved ? 'positive' : 'negative',
        text: improved
          ? `Saúde das automações: subiu de ${Math.round(prevHealth)}% para ${Math.round(lastHealth)}%.`
          : `Automações em manutenção: saúde caiu de ${Math.round(prevHealth)}% para ${Math.round(lastHealth)}%.`,
        action: 'Priorizar a correção das automações instáveis.',
      });
    } else {
      indicators.push({
        key: 'saude',
        kind: lastHealth >= 80 ? 'positive' : 'negative',
        text: `Saúde das automações: ${Math.round(lastHealth)}% homologadas.`,
        action: 'Priorizar a correção das automações instáveis.',
      });
    }
  }

  // 6) Evolucao dos testes automatizados (producao deste mes vs mes anterior)
  if (lastMonth && prevMonth) {
    const k1 = kpi1MonthlyDelta(automationRows);
    if (k1) {
      const pctText = k1.pct !== null ? ` (${fmtPct1(k1.pct * 100)})` : '';
      indicators.push({
        key: 'evolucaoTestes',
        kind: k1.delta >= 0 ? 'positive' : 'negative',
        text: `Testes automatizados: ${k1.delta >= 0 ? 'aumento' : 'queda'} de ${formatIntLocal(Math.abs(k1.delta))}${pctText} no período.`,
        action: 'Manter o ritmo de automação e revisar prioridades do backlog.',
      });
    }
  }

  // 7) Outros: eficiencia vs planejamento mensal (usa a formula ja existente no projeto)
  if (lastMonth && prevMonth) {
    const kpi3 = kpi3EfficiencyVariation(automationRows);
    if (kpi3) {
      indicators.push({
        key: 'eficiencia',
        kind: kpi3.variation >= 0 ? 'positive' : 'negative',
        text: `Eficiência (Realizado ÷ Planejado): ${kpi3.status.toLowerCase()} em relação ao mês anterior.`,
        action: 'Revisar o planejamento mensal para alinhar com a capacidade real.',
      });
    }
  }

  const positives = indicators.filter((i) => i.kind === 'positive').slice(0, 3);
  const attentions = indicators.filter((i) => i.kind === 'negative').slice(0, 3);
  const actions = attentions.map((i) => i.action).slice(0, 3);

  // ------------------------------------------------------------------------
  // Frase de resultado geral (leitura de conjunto, no maximo ~25 palavras)
  // ------------------------------------------------------------------------
  let overallSentence;
  if (indicators.length === 0) {
    overallSentence = 'Ainda não há indicadores suficientes para avaliar a tendência geral do período.';
  } else if (attentions.length === 0) {
    overallSentence = 'Os indicadores apresentam evolução positiva neste período, sem pontos de atenção relevantes.';
  } else if (positives.length === 0) {
    overallSentence = 'Os principais indicadores pioraram em relação ao período anterior e exigem ações de correção.';
  } else if (positives.length >= attentions.length) {
    overallSentence = 'O período apresenta resultado majoritariamente positivo, com alguns pontos que merecem atenção.';
  } else {
    overallSentence = 'O período apresenta resultado misto, com pontos de atenção que exigem ações de correção.';
  }

  return {
    insufficientData: false,
    sections: buildSummarySections(automationRows, squadRows, options),
    noPreviousPeriod,
    periodLabel,
    overallSentence,
    positives,
    attentions,
    actions,
  };
}

function formatIntLocal(v) {
  return new Intl.NumberFormat('pt-BR').format(Math.round(v || 0));
}

// ============================================================================
// RESUMO EXECUTIVO SEGMENTADO (Automacao / Bugs / Agilidade)
// Reaproveita as MESMAS formulas dos cards do dashboard. So acrescenta a
// comparacao com o periodo anterior para dizer se houve crescimento, queda
// ou "nao houve crescimento".
// ============================================================================
function fmtPctLocal(fraction) {
  return `${(fraction * 100).toFixed(1).replace('.', ',')}%`;
}

function fmtPp(diffFraction) {
  const v = diffFraction * 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} p.p.`;
}

/**
 * Monta a tendencia de um indicador.
 * higherIsBetter=false -> usado para bugs (subir e ruim).
 * words = { up, down, flat } textos especificos; ref = periodo de comparacao.
 */
function trendInfo(diff, { higherIsBetter = true, ref, unit = (d) => formatIntLocal(Math.abs(d)), words } = {}) {
  if (diff === null || diff === undefined || !Number.isFinite(diff)) {
    return { dir: 'none', text: 'Sem período anterior para comparação' };
  }
  const w = words || { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento' };
  const refText = ref ? ` em relação a ${ref}` : '';
  const eps = 1e-9;
  if (Math.abs(diff) < eps) return { dir: 'flat', text: `${w.flat}${refText}` };
  const up = diff > 0;
  return {
    dir: up ? 'up' : 'down',
    good: up === higherIsBetter,
    text: `${up ? w.up : w.down} ${unit(diff)}${refText}`,
  };
}

function sectionConclusion(metrics, nomeArea, noGrowthText) {
  const comparable = metrics.filter((m) => m.trend && m.trend.dir && m.trend.dir !== 'none');
  if (!comparable.length) return `Sem período anterior para avaliar a evolução de ${nomeArea}.`;
  const good = comparable.filter((m) => m.trend.good === true).length;
  const bad = comparable.filter((m) => m.trend.good === false).length;
  const ups = comparable.filter((m) => m.trend.dir === 'up' && m.growth).length;
  const growthMetrics = comparable.filter((m) => m.growth);
  if (growthMetrics.length && ups === 0) {
    return noGrowthText || `Não houve crescimento em ${nomeArea} em relação ao período anterior.`;
  }
  if (good === 0 && bad === 0) return `Sem variação nos indicadores de ${nomeArea} em relação ao período anterior.`;
  if (bad === 0 && good > 0) return `${nomeArea[0].toUpperCase()}${nomeArea.slice(1)}: evolução positiva no período.`;
  if (good === 0 && bad > 0) return `${nomeArea[0].toUpperCase()}${nomeArea.slice(1)}: indicadores pioraram no período.`;
  return `${nomeArea[0].toUpperCase()}${nomeArea.slice(1)}: resultado misto, com pontos de atenção.`;
}

function automationSection(automationRows) {
  const months = filledAutomationRows(automationRows || []);
  if (!months.length) return { key: 'automacao', title: 'Automação', icon: '🤖', period: 'Sem meses cadastrados', metrics: [], conclusion: 'Sem dados de automação cadastrados.' };
  const last = months[months.length - 1];
  const prev = months.length >= 2 ? months[months.length - 2] : null;
  const ref = prev ? prev.month : null;

  const planned = toNum(last.planned) || 0;
  const realized = toNum(last.realized) || 0;
  const homologated = toNum(last.homologated) || 0;
  const pct = planned ? realized / planned : 0;

  const metrics = [];
  metrics.push({
    label: 'Automações realizadas',
    value: formatIntLocal(realized),
    growth: true,
    trend: trendInfo(prev ? realized - (toNum(prev.realized) || 0) : null, {
      ref, words: { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento de automações' },
      unit: (d) => `${d > 0 ? '+' : ''}${formatIntLocal(Math.abs(d))} ${Math.abs(d) === 1 ? 'automação' : 'automações'}`,
    }),
  });
  metrics.push({
    label: 'Automações planejadas',
    value: formatIntLocal(planned),
    trend: trendInfo(prev ? planned - (toNum(prev.planned) || 0) : null, { ref, words: { up: 'Aumento de', down: 'Redução de', flat: 'Sem alteração no planejado' } }),
  });
  const prevPct = prev && toNum(prev.planned) ? (toNum(prev.realized) || 0) / toNum(prev.planned) : null;
  metrics.push({
    label: '% Geral automatizado realizado',
    value: fmtPctLocal(pct),
    growth: true,
    trend: trendInfo(prevPct === null ? null : pct - prevPct, { ref, unit: (d) => fmtPp(Math.abs(d)).replace('+', '') }),
  });
  const healthRate = homologationRate(last.realized, last.homologated);
  metrics.push({
    label: 'Saúde da automação (homologadas)',
    value: `${formatIntLocal(homologated)} · ${fmtPctLocal(healthRate)}`,
    growth: true,
    trend: trendInfo(prev ? homologated - (toNum(prev.homologated) || 0) : null, { ref, unit: (d) => `${d > 0 ? '+' : ''}${formatIntLocal(Math.abs(d))} ${Math.abs(d) === 1 ? 'homologada' : 'homologadas'}`, words: { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento de homologadas' } }),
  });
  const kpi3 = kpi3EfficiencyVariation(automationRows);
  if (kpi3) {
    const dir = kpi3.status === 'Melhorou' ? 'up' : kpi3.status === 'Piorou' ? 'down' : 'flat';
    metrics.push({
      label: 'Eficiência vs planejamento',
      value: fmtPctLocal(kpi3.current),
      growth: true,
      trend: {
        dir,
        ...(dir === 'flat' ? {} : { good: dir === 'up' }),
        text: dir === 'flat'
          ? `Não houve crescimento da eficiência em relação a ${ref} (${fmtPctLocal(kpi3.previous)})`
          : `${kpi3.status} em relação a ${ref}: ${fmtPctLocal(kpi3.previous)} → ${fmtPctLocal(kpi3.current)} (${fmtPp(kpi3.current - kpi3.previous)})`,
      },
    });
  }

  return {
    key: 'automacao',
    title: 'Automação',
    icon: '🤖',
    period: prev ? `${last.month} vs ${prev.month}` : `${last.month} (sem mês anterior)`,
    metrics,
    conclusion: sectionConclusion(metrics, 'automação', 'Não houve crescimento da automação em relação ao período anterior.'),
  };
}

function bugsSection(squadRows) {
  const rows = filledSquadBugRows(squadRows || []);
  if (!rows.length) return { key: 'bugs', title: 'Bugs', icon: '🐞', period: 'Sem sprints com bugs cadastrados', metrics: [], conclusion: 'Sem dados de bugs cadastrados.' };
  const last = rows[rows.length - 1];
  const prev = rows.length >= 2 ? rows[rows.length - 2] : null;
  const ref = prev ? (prev.sprint || 'sprint anterior') : null;
  const bugWord = (d) => `${formatIntLocal(Math.abs(d))} ${Math.abs(d) === 1 ? 'bug' : 'bugs'}`;

  // Mesma formula dos cards: Backlog = Abertos - Resolvidos - Cancelados
  const sum = (list, f) => list.reduce((a, r) => a + (toNum(r[f]) || 0), 0);
  const activeAll = (squadRows || []).filter((r) => isRowActive(r));
  const totalOpened = sum(rows, 'bugsOpened');
  const totalResolved = sum(rows, 'bugsResolved');
  const totalCancelled = sum(activeAll, 'bugsCancelled');
  const backlog = totalOpened - totalResolved - totalCancelled;
  const before = rows.slice(0, -1);
  const lastCancelled = toNum(last.bugsCancelled) || 0;
  const backlogBefore = prev ? sum(before, 'bugsOpened') - sum(before, 'bugsResolved') - (totalCancelled - lastCancelled) : null;

  const metrics = [];
  metrics.push({
    label: 'Backlog atual',
    value: formatIntLocal(backlog),
    detail: `Abertos ${formatIntLocal(totalOpened)} · Resolvidos ${formatIntLocal(totalResolved)} · Cancelados ${formatIntLocal(totalCancelled)}`,
    trend: trendInfo(backlogBefore === null ? null : backlog - backlogBefore, { higherIsBetter: false, ref, unit: bugWord, words: { up: 'Aumento de', down: 'Redução de', flat: 'Não houve aumento do backlog' } }),
  });
  const k5 = kpi5BugsOpenedTrend(squadRows);
  metrics.push({
    label: `Bugs abertos na ${last.sprint || 'sprint mais recente'}`,
    value: formatIntLocal(k5 ? k5.opened : 0),
    trend: trendInfo(k5 ? k5.delta : null, { higherIsBetter: false, ref, unit: bugWord, words: { up: 'Aumento de', down: 'Redução de', flat: 'Não houve aumento de bugs abertos' } }),
  });
  const resolvedLast = toNum(last.bugsResolved) || 0;
  metrics.push({
    label: `Bugs resolvidos na ${last.sprint || 'sprint mais recente'}`,
    value: formatIntLocal(resolvedLast),
    growth: true,
    trend: trendInfo(prev ? resolvedLast - (toNum(prev.bugsResolved) || 0) : null, { ref, unit: bugWord, words: { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento de bugs resolvidos' } }),
  });
  const k8 = bugsGeneralResolutionRate(squadRows);
  const k8Before = prev ? bugsGeneralResolutionRate(before) : null;
  metrics.push({
    label: 'Taxa geral de resolução',
    value: fmtPctLocal(k8 ? k8.rate : 0),
    growth: true,
    trend: trendInfo(k8 && k8Before ? k8.rate - k8Before.rate : null, { ref: prev ? `até a ${prev.sprint || 'sprint anterior'}` : null, unit: (d) => fmtPp(Math.abs(d)).replace('+', '') }),
  });

  return {
    key: 'bugs',
    title: 'Bugs — Esteira de Desenvolvimento',
    icon: '🐞',
    period: prev ? `${last.sprint || 'Sprint mais recente'} vs ${prev.sprint || 'sprint anterior'}` : `${last.sprint || 'Sprint mais recente'} (sem sprint anterior)`,
    metrics,
    conclusion: sectionConclusion(metrics, 'bugs', 'Não houve crescimento na resolução de bugs em relação ao período anterior.'),
  };
}

/**
 * Agilidade: mesmo periodo dos cards (2 ultimas sprints, ou o Filtro de Sprints
 * se estiver aplicado) comparado com o mesmo numero de sprints imediatamente antes.
 */
function agilitySection(squadRows, { sprintStartId, sprintEndId } = {}) {
  const list = selectableSprints(squadRows);
  if (!list.length) return { key: 'agilidade', title: 'Agilidade', icon: '🏃', period: 'Sem sprints cadastradas', metrics: [], conclusion: 'Sem dados de agilidade cadastrados.' };

  let startIdx;
  let endIdx;
  const range = sprintStartId && sprintEndId ? sprintRange(squadRows, sprintStartId, sprintEndId) : null;
  if (range) {
    startIdx = list.findIndex((r) => String(r.id) === String(range[0].id));
    endIdx = startIdx + range.length - 1;
  } else {
    endIdx = list.length - 1;
    startIdx = Math.max(0, list.length - 2);
  }
  const n = endIdx - startIdx + 1;
  const cur = list.slice(startIdx, endIdx + 1);
  const prevWin = startIdx - n >= 0 ? list.slice(startIdx - n, startIdx) : null;

  const agg = (rows) => {
    const planned = rows.reduce((a, r) => a + (toNum(r.pointsPlanned) || 0), 0);
    const delivered = rows.reduce((a, r) => a + (toNum(r.pointsDelivered) || 0), 0);
    const bugs = rows.reduce((a, r) => a + (toNum(r.bugsOpened) || 0), 0);
    return {
      planned,
      delivered,
      ratio: planned ? delivered / planned : 0,
      velocity: rows.length ? delivered / rows.length : 0,
      bugRate: delivered ? (bugs / delivered) * 100 : null,
      bugs,
    };
  };
  const label = (rows) => (rows.length === 1 ? (rows[0].sprint || '—') : `${rows[0].sprint || '—'} a ${rows[rows.length - 1].sprint || '—'}`);
  const c = agg(cur);
  const p = prevWin ? agg(prevWin) : null;
  const ref = prevWin ? label(prevWin) : null;
  const pts = (d) => `${formatIntLocal(Math.abs(d))} pts`;

  // Taxa de bugs: sem filtro usa a mesma regra do card (sprint mais recente vs sprint anterior);
  // com filtro, o intervalo selecionado vs o mesmo numero de sprints anteriores.
  let bugsRate;
  let bugDiff = null;
  let bugRef = ref;
  if (range) {
    bugsRate = { bugsOpened: c.bugs, rate: c.bugRate };
    if (p && c.bugRate !== null && p.bugRate !== null) bugDiff = c.bugRate - p.bugRate;
  } else {
    bugsRate = bugsRatePerSprint(squadRows);
    const byEnd = (squadRows || [])
      .filter((r) => isRowActive(r) && r.endDate && isNum(r.pointsDelivered))
      .slice()
      .sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
    if (byEnd.length >= 2 && bugsRate && bugsRate.rate !== null) {
      const pv = byEnd[byEnd.length - 2];
      const pvDelivered = toNum(pv.pointsDelivered) || 0;
      if (pvDelivered) {
        bugDiff = bugsRate.rate - ((toNum(pv.bugsOpened) || 0) / pvDelivered) * 100;
        bugRef = pv.sprint || 'sprint anterior';
      }
    }
  }

  const metrics = [
    {
      label: 'Pontos entregues / planejados',
      value: `${formatIntLocal(c.delivered)} / ${formatIntLocal(c.planned)}`,
      growth: true,
      trend: trendInfo(p ? c.delivered - p.delivered : null, { ref, unit: pts, words: { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento de pontos entregues' } }),
    },
    {
      label: '% de entrega',
      value: fmtPctLocal(c.ratio),
      growth: true,
      trend: trendInfo(p ? c.ratio - p.ratio : null, { ref, unit: (d) => fmtPp(Math.abs(d)).replace('+', '') }),
    },
    {
      label: 'Velocity',
      value: formatIntLocal(c.velocity),
      growth: true,
      trend: trendInfo(p ? Math.round(c.velocity) - Math.round(p.velocity) : null, { ref, unit: pts, words: { up: 'Crescimento de', down: 'Queda de', flat: 'Não houve crescimento da velocity' } }),
    },
    {
      label: 'Taxa de bugs por sprint',
      value: bugsRate && bugsRate.rate !== null
        ? `${formatIntLocal(bugsRate.bugsOpened)} ${bugsRate.bugsOpened === 1 ? 'bug' : 'bugs'} · ${bugsRate.rate.toFixed(2).replace('.', ',')}%`
        : '—',
      trend: trendInfo(bugDiff, {
        higherIsBetter: false, ref: bugRef, unit: (d) => fmtPp(Math.abs(d) / 100).replace('+', ''),
        words: { up: 'Aumento de', down: 'Redução de', flat: 'Não houve aumento da taxa de bugs' },
      }),
    },
  ];

  return {
    key: 'agilidade',
    title: 'Agilidade',
    icon: '🏃',
    period: `${label(cur)} (${n} ${n === 1 ? 'sprint' : 'sprints'}${range ? ' · filtro aplicado' : ''})${ref ? ` vs ${ref}` : ''}`,
    metrics,
    conclusion: sectionConclusion(metrics, 'agilidade', 'Não houve crescimento da agilidade em relação ao período anterior.'),
  };
}

function buildSummarySections(automationRows, squadRows, options = {}) {
  return [automationSection(automationRows), bugsSection(squadRows), agilitySection(squadRows, options)];
}

// ============================================================================
// METAS + SCORECARD DA SQUAD
// Fonte UNICA dos numeros usados na faixa de veredito, na Visao Geral e no
// status por meta. Reaproveita exatamente as formulas dos cards do dashboard.
// ============================================================================
/** Metas iniciais sugeridas (cada squad pode ajustar no Cadastro) */
const DEFAULT_TARGETS = {
  automationPct: 80, // % geral automatizado realizado (acumulado) - minimo
  health: 90,        // % saude das automacoes (homologadas / realizadas) - minimo
  delivery: 90,      // % de entrega da sprint (entregue / planejado) - minimo
  bugRate: 5,        // taxa de bugs (% bugs abertos / pontos entregues) - maximo
  backlog: 5,        // backlog de bugs pendentes - maximo
  resolution: 90,    // taxa geral de resolucao de bugs - minimo
};

/** Definicao de cada meta: sentido (maior/menor e melhor) e unidade */
const TARGET_DEFS = {
  automationPct: { label: '% automatizado do planejado', higherIsBetter: true, unit: '%' },
  health: { label: 'Saúde das automações', higherIsBetter: true, unit: '%' },
  delivery: { label: '% de entrega das sprints', higherIsBetter: true, unit: '%' },
  bugRate: { label: 'Taxa de bugs por ponto entregue', higherIsBetter: false, unit: '%' },
  backlog: { label: 'Backlog de bugs pendentes', higherIsBetter: false, unit: 'bugs' },
  resolution: { label: 'Taxa geral de resolução de bugs', higherIsBetter: true, unit: '%' },
};

/** Mescla metas salvas com as sugeridas (campos vazios/invalidos usam a sugerida) */
function resolveTargets(saved) {
  const out = { ...DEFAULT_TARGETS };
  Object.keys(DEFAULT_TARGETS).forEach((k) => {
    if (saved && isNum(saved[k])) out[k] = toNum(saved[k]);
  });
  return out;
}

/**
 * Status de um valor contra a meta: 'good' (na meta), 'warn' (perto) ou 'bad' (fora).
 * Maior e melhor: >= meta -> good; >= 90% da meta -> warn.
 * Menor e melhor: <= meta -> good; ate 25% acima da meta (ou 1 unidade) -> warn.
 */
function targetStatus(value, target, higherIsBetter = true) {
  if (value === null || value === undefined || !Number.isFinite(value) || target === null || target === undefined) return 'none';
  if (higherIsBetter) {
    if (value >= target) return 'good';
    if (value >= target * 0.9) return 'warn';
    return 'bad';
  }
  if (value <= target) return 'good';
  if (value <= target * 1.25 || value - target <= 1) return 'warn';
  return 'bad';
}

/** Backlog acumulado sprint a sprint (Abertos - Resolvidos - Cancelados), na ordem cadastrada */
function backlogSeries(squadRows) {
  let acc = 0;
  let started = false;
  return (squadRows || []).filter((r) => isRowActive(r)).map((r) => {
    const has = isNum(r.bugsOpened) || isNum(r.bugsResolved) || isNum(r.bugsCancelled);
    if (!has) return { sprint: r.sprint || '—', value: null };
    started = true;
    acc += (toNum(r.bugsOpened) || 0) - (toNum(r.bugsResolved) || 0) - (toNum(r.bugsCancelled) || 0);
    return { sprint: r.sprint || '—', value: started ? acc : null };
  });
}

/**
 * Scorecard da squad: os indicadores principais, cada um com valor, meta,
 * status e periodo. options.sprintStartId/sprintEndId = Filtro de Sprints.
 */
function squadScorecard(automationRows, squadRows, savedTargets, options = {}) {
  const t = resolveTargets(savedTargets);
  const months = filledAutomationRows(automationRows || []);
  const lastMonth = months[months.length - 1] || null;

  // Automacao (acumulado do ultimo mes preenchido) - mesma regra do card "% Geral automatizado"
  const totals = lastCumulativeTotals(automationRows || []);
  const automationPct = lastMonth && totals.planned ? (totals.realized / totals.planned) * 100 : null;
  const healthRate = lastMonth ? homologationRate(lastMonth.realized, lastMonth.homologated) * 100 : null;

  // Agilidade - mesma regra dos cards (2 ultimas sprints ou o filtro)
  const range = options.sprintStartId && options.sprintEndId ? sprintRangeMetrics(squadRows, options.sprintStartId, options.sprintEndId) : null;
  const agg = range ? { totalPlanned: range.totalPlanned, totalDelivered: range.totalDelivered } : lastSprintsAggregate(squadRows || [], 2);
  const vel = range ? range.velocity : velocity(squadRows || [], 2);
  const bugsRate = range ? range.bugsRate : bugsRatePerSprint(squadRows || []);
  const sprintList = selectableSprints(squadRows);
  const periodRows = range ? range.rows : sprintList.slice(Math.max(0, sprintList.length - 2));
  const sprintPeriod = periodRows.length
    ? (periodRows.length === 1 ? (periodRows[0].sprint || '—') : `${periodRows[0].sprint || '—'} a ${periodRows[periodRows.length - 1].sprint || '—'}`)
    : 'Sem sprints';
  const delivery = agg.totalPlanned ? (agg.totalDelivered / agg.totalPlanned) * 100 : null;

  // Bugs - mesma formula do card Backlog Atual e do KPI8
  const bugRows = filledSquadBugRows(squadRows || []);
  const totalOpened = bugRows.reduce((a, r) => a + (toNum(r.bugsOpened) || 0), 0);
  const totalResolved = bugRows.reduce((a, r) => a + (toNum(r.bugsResolved) || 0), 0);
  const totalCancelled = (squadRows || []).filter((r) => isRowActive(r)).reduce((a, r) => a + (toNum(r.bugsCancelled) || 0), 0);
  const backlog = bugRows.length ? totalOpened - totalResolved - totalCancelled : null;
  const k8 = bugsGeneralResolutionRate(squadRows || []);
  const lastBugSprint = bugRows[bugRows.length - 1];

  const item = (key, value, period, extra = {}) => ({
    key,
    label: TARGET_DEFS[key].label,
    value,
    target: t[key],
    higherIsBetter: TARGET_DEFS[key].higherIsBetter,
    unit: TARGET_DEFS[key].unit,
    status: targetStatus(value, t[key], TARGET_DEFS[key].higherIsBetter),
    period,
    ...extra,
  });

  const monthPeriod = lastMonth ? `Acumulado até ${lastMonth.month}` : 'Sem meses cadastrados';
  const items = {
    automationPct: item('automationPct', automationPct, monthPeriod, { realized: totals.realized, planned: totals.planned }),
    health: item('health', healthRate, lastMonth ? `Mês: ${lastMonth.month}` : 'Sem meses cadastrados', { homologated: totals.homologated, realized: totals.realized }),
    delivery: item('delivery', delivery, sprintPeriod + (range ? ' (filtro)' : ''), { delivered: agg.totalDelivered, planned: agg.totalPlanned, velocity: vel }),
    bugRate: item('bugRate', bugsRate && bugsRate.rate !== null ? bugsRate.rate : null, range ? `${sprintPeriod} (filtro)` : (bugsRate ? 'Sprint mais recente' : 'Sem sprints'), { bugsOpened: bugsRate ? bugsRate.bugsOpened : 0 }),
    backlog: item('backlog', backlog, lastBugSprint ? `Total até ${lastBugSprint.sprint || 'a sprint mais recente'}` : 'Sem bugs cadastrados', { totalOpened, totalResolved, totalCancelled }),
    resolution: item('resolution', k8 ? k8.rate * 100 : null, 'Todas as sprints'),
  };

  // Faixa de veredito: os 4 indicadores de cabeca
  const headline = ['automationPct', 'delivery', 'backlog', 'health'].map((k) => items[k]);
  const evaluated = headline.filter((i) => i.status !== 'none');
  const onTarget = evaluated.filter((i) => i.status === 'good').length;
  const offTarget = evaluated.filter((i) => i.status === 'bad').length;
  let overall = 'none';
  if (evaluated.length) overall = offTarget > 0 ? 'bad' : onTarget === evaluated.length ? 'good' : 'warn';

  return { targets: t, items, headline, onTarget, evaluatedCount: evaluated.length, overall };
}

// Exporta tudo em um unico objeto global simples (sem bundler / modulos ES)
window.KpiCalc = {
  isNum,
  toNum,
  isRowActive,
  automationPercentage,
  resolutionRate,
  homologationRate,
  filledAutomationRows,
  filledSquadBugRows,
  kpi1MonthlyDelta,
  kpi1Display,
  kpi2QuarterlyGrowth,
  kpi3EfficiencyVariation,
  kpi4QuarterlyEfficiency,
  kpi4Phrase,
  kpi5BugsOpenedTrend,
  kpi7MonthlyHomologationRate,
  lastCumulativeTotals,
  automationDeltaSeries,
  lastMonthHomologation,
  lastSprintsAggregate,
  velocity,
  selectableSprints,
  sprintRange,
  sprintRangeMetrics,
  bugsGeneralResolutionRate,
  bugsRatePerSprint,
  buildExecutiveSummary,
  buildSummarySections,
  DEFAULT_TARGETS,
  TARGET_DEFS,
  resolveTargets,
  targetStatus,
  backlogSeries,
  squadScorecard,
  trend,
};
})();
