const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./setup');

// ---------------------------------------------------------------------------
// Helpers basicos
// ---------------------------------------------------------------------------
test('isNum / toNum tratam vazio, null e undefined como "sem valor"', () => {
  assert.equal(C.isNum(''), false);
  assert.equal(C.isNum(null), false);
  assert.equal(C.isNum(undefined), false);
  assert.equal(C.isNum(0), true);
  assert.equal(C.isNum('5'), true);
  assert.equal(C.toNum(''), null);
  assert.equal(C.toNum('7'), 7);
});

test('automationPercentage evita divisao por zero quando Planejado esta vazio/zero', () => {
  assert.equal(C.automationPercentage(0, 10), 0);
  assert.equal(C.automationPercentage('', 10), 0);
  assert.equal(C.automationPercentage(10, 5), 0.5);
});

test('resolutionRate trata Abertos=0 sem quebrar', () => {
  assert.equal(C.resolutionRate(0, 0), 0); // nada aberto, nada resolvido -> 0%
  assert.equal(C.resolutionRate(0, 3), 1); // resolveu algo sem nada "aberto" registrado -> 100%
  assert.equal(C.resolutionRate(10, 5), 0.5);
});

test('homologationRate nunca passa de 100%, mesmo com Homologadas > Realizados', () => {
  assert.equal(C.homologationRate(10, 8), 0.8);
  assert.equal(C.homologationRate(6, 9), 1); // homologou mais do que o realizado do mes -> capped em 100%
});

test('isRowActive: linha sem o campo "active" continua contando (compatibilidade com dados antigos)', () => {
  assert.equal(C.isRowActive({}), true);
  assert.equal(C.isRowActive({ active: true }), true);
  assert.equal(C.isRowActive({ active: false }), false);
});

// ---------------------------------------------------------------------------
// KPI 1 - Crescimento Mensal (compara PRODUCAO do mes atual vs mes anterior)
// ---------------------------------------------------------------------------
test('kpi1MonthlyDelta: delta = quantidade produzida no mes atual; pct = variacao dessa producao vs mes anterior', () => {
  // Producao de cada mes = diferenca entre os acumulados (mesma logica do grafico).
  // A=480 (base) -> B: producao 5 (485-480) -> C: producao 10 (495-485): producao subiu -> "maior"
  const up = C.kpi1MonthlyDelta([
    { month: 'A', planned: 1, realized: 480, active: true },
    { month: 'B', planned: 1, realized: 485, active: true },
    { month: 'C', planned: 1, realized: 495, active: true },
  ]);
  assert.equal(up.delta, 10); // "+10 automacoes criadas" (producao do mes atual)
  assert.ok(Math.abs(up.pct - 1) < 0.0001); // 100% maior que a producao do mes anterior (5 -> 10)

  // B: producao 5 (485-480) -> C: producao 5 (490-485): mesma producao -> "sem alteracao"
  const flat = C.kpi1MonthlyDelta([
    { month: 'A', planned: 1, realized: 480, active: true },
    { month: 'B', planned: 1, realized: 485, active: true },
    { month: 'C', planned: 1, realized: 490, active: true },
  ]);
  assert.equal(flat.delta, 5);
  assert.equal(flat.pct, 0);

  // B: producao 10 (490-480) -> C: producao 2 (492-490): caiu -> "menor" (exemplo real reportado)
  const down = C.kpi1MonthlyDelta([
    { month: 'A', planned: 1, realized: 480, active: true },
    { month: 'B', planned: 1, realized: 490, active: true },
    { month: 'C', planned: 1, realized: 492, active: true },
  ]);
  assert.equal(down.delta, 2); // "+2 automacoes criadas"
  assert.ok(Math.abs(down.pct + 0.8) < 0.0001); // 80% menor que a producao do mes anterior (10 -> 2)
});

test('kpi1MonthlyDelta: ignora meses desmarcados (checkbox "Incluir")', () => {
  const rows = [
    { month: 'Jan', planned: 10, realized: 5, active: true },
    { month: 'Fev', planned: 12, realized: 20, active: false }, // desmarcado - deve ser ignorado
    { month: 'Mar', planned: 15, realized: 14, active: true },
  ];
  // sem Fev, compara direto Jan(5) x Mar(14) -> delta = 14-5 = 9
  const r = C.kpi1MonthlyDelta(rows);
  assert.equal(r.delta, 9);
});

test('kpi1MonthlyDelta: retorna null sem pelo menos 2 meses preenchidos', () => {
  assert.equal(C.kpi1MonthlyDelta([]), null);
  assert.equal(C.kpi1MonthlyDelta([{ month: 'Jan', planned: 10, realized: 5, active: true }]), null);
});

// ---------------------------------------------------------------------------
// KPI 3 - Eficiencia vs Planejamento (variacao % da eficiencia, nao p.p.)
// ---------------------------------------------------------------------------
test('kpi3EfficiencyVariation bate com o exemplo de referencia (Maio/Junho -> 14,10%)', () => {
  const rows = [
    { month: 'Mai', planned: 188, realized: 68, active: true },
    { month: 'Jun', planned: 189, realized: 78, active: true },
  ];
  const r = C.kpi3EfficiencyVariation(rows);
  // variation vem como fracao (0.1409... = 14,10%), nao multiplicada por 100
  assert.ok(Math.abs(r.variation - 0.1409897292250232) < 0.0001);
  assert.equal(r.status, 'Melhorou');
});

test('kpi3EfficiencyVariation retorna null quando a eficiencia do mes anterior e zero (evita divisao por zero)', () => {
  const rows = [
    { month: 'Mai', planned: 100, realized: 0, active: true },
    { month: 'Jun', planned: 100, realized: 10, active: true },
  ];
  assert.equal(C.kpi3EfficiencyVariation(rows), null);
});

// ---------------------------------------------------------------------------
// KPI 5 - Taxa de Abertura de Bugs por Sprint (diferenca absoluta + %)
// ---------------------------------------------------------------------------
test('kpi5BugsOpenedTrend calcula a diferenca de bugs abertos entre as 2 ultimas sprints', () => {
  const squad = [
    { endDate: '2026-06-01', bugsOpened: 5, active: true },
    { endDate: '2026-07-01', bugsOpened: 7, active: true },
  ];
  const r = C.kpi5BugsOpenedTrend(squad);
  assert.equal(r.delta, 2);
  assert.equal(r.pct, 0.4);
});

test('kpi5BugsOpenedTrend: com so 1 sprint, retorna a quantidade mas delta/pct nulos', () => {
  const r = C.kpi5BugsOpenedTrend([{ endDate: '2026-06-01', bugsOpened: 5, active: true }]);
  assert.equal(r.opened, 5);
  assert.equal(r.delta, null);
});

test('kpi5BugsOpenedTrend ordena por Data Fim real, nao pela ordem do array', () => {
  // SPRINT 33 aparece primeiro no array mas termina DEPOIS da SPRINT 32
  const squad = [
    { sprint: 'SPRINT 33', endDate: '2026-07-31', bugsOpened: 7, active: true },
    { sprint: 'SPRINT 32', endDate: '2026-06-15', bugsOpened: 2, active: true },
  ];
  const r = C.kpi5BugsOpenedTrend(squad);
  assert.equal(r.opened, 7); // a mais recente por DATA (SPRINT 33) e a atual
  assert.equal(r.delta, 5); // 7 - 2
});

// ---------------------------------------------------------------------------
// Agregados de Agilidade
// ---------------------------------------------------------------------------
test('lastSprintsAggregate soma somente as ultimas N sprints preenchidas', () => {
  const squad = [
    { pointsPlanned: 50, pointsDelivered: 40, active: true },
    { pointsPlanned: 45, pointsDelivered: 55, active: true },
  ];
  const agg = C.lastSprintsAggregate(squad, 2);
  assert.equal(agg.totalPlanned, 95);
  assert.equal(agg.totalDelivered, 95);
});

test('bugsRatePerSprint bate com o exemplo de referencia (74 pts, 6 bugs -> 8,11%)', () => {
  const r = C.bugsRatePerSprint([{ endDate: '2026-06-01', pointsDelivered: 74, bugsOpened: 6, active: true }]);
  assert.ok(Math.abs(r.rate - 8.108108108108109) < 0.0001);
});

test('bugsGeneralResolutionRate soma tambem os bugs cancelados (KPI8)', () => {
  const squad = [
    { endDate: '2026-06-01', bugsOpened: 7, bugsResolved: 7, bugsCancelled: 0, active: true },
    { endDate: '2026-06-15', bugsOpened: 5, bugsResolved: 4, bugsCancelled: 0, active: true },
    { endDate: '2026-06-29', bugsOpened: 4, bugsResolved: 4, bugsCancelled: 0, active: true },
    { endDate: '2026-07-13', bugsOpened: 7, bugsResolved: 7, bugsCancelled: 1, active: true },
  ];
  const r = C.bugsGeneralResolutionRate(squad);
  assert.equal(r.totalOpened, 23);
  assert.equal(r.totalResolved, 22);
  assert.equal(r.totalCancelled, 1);
});

// ---------------------------------------------------------------------------
// Resumo Executivo - nunca deve gerar NaN/Infinity, e trata dados insuficientes
// ---------------------------------------------------------------------------
test('buildExecutiveSummary informa dados insuficientes quando nao ha nenhum periodo', () => {
  const s = C.buildExecutiveSummary([], []);
  assert.equal(s.insufficientData, true);
});

test('buildExecutiveSummary avisa "sem periodo anterior" quando ha so 1 mes cadastrado', () => {
  const s = C.buildExecutiveSummary([{ month: 'Jul', planned: 13, realized: 6, homologated: 5, active: true }], []);
  assert.equal(s.insufficientData, false);
  assert.equal(s.noPreviousPeriod, true);
});

test('buildExecutiveSummary nunca retorna NaN/Infinity/undefined nos textos gerados', () => {
  const automation = [
    { month: 'Jun', planned: 6, realized: 5, homologated: 5, active: true },
    { month: 'Jul', planned: 13, realized: 6, homologated: 5, active: true },
  ];
  const squad = [
    { endDate: '2026-06-15', pointsPlanned: 53, pointsDelivered: 38, bugsOpened: 2, bugsResolved: 2, active: true },
    { endDate: '2026-07-13', pointsPlanned: 56, pointsDelivered: 62, bugsOpened: 5, bugsResolved: 4, active: true },
  ];
  const s = C.buildExecutiveSummary(automation, squad);
  const allText = JSON.stringify(s);
  assert.ok(!allText.includes('NaN'));
  assert.ok(!allText.includes('Infinity'));
  assert.ok(!allText.includes('undefined'));
  assert.ok(!allText.includes('null'));
  assert.ok(s.positives.length + s.attentions.length <= 6); // no maximo 3 + 3
  assert.ok(s.actions.length <= 3);
});

// ---------------------------------------------------------------------------
// Filtro de Sprints (Agilidade)
// ---------------------------------------------------------------------------
const sprintRows = [
  { id: 's32', sprint: 'Sprint 32', pointsPlanned: 50, pointsDelivered: 74, bugsOpened: 1, active: true },
  { id: 's33', sprint: 'Sprint 33', pointsPlanned: 56, pointsDelivered: 62, bugsOpened: 2, active: true },
  { id: 's34', sprint: 'Sprint 34', pointsPlanned: 64, pointsDelivered: 69, bugsOpened: 0, active: true },
  { id: 's35', sprint: 'Sprint 35', pointsPlanned: 61, pointsDelivered: 56, bugsOpened: 3, active: true },
  { id: 'sx', sprint: 'Desmarcada', pointsPlanned: 10, pointsDelivered: 10, active: false },
  { id: 'sv', sprint: 'Sem pontos', pointsPlanned: '', pointsDelivered: '', active: true },
];

test('sprintRangeMetrics soma/media apenas as sprints do intervalo (33 a 35)', () => {
  const m = C.sprintRangeMetrics(sprintRows, 's33', 's35');
  assert.equal(m.count, 3);
  assert.equal(m.totalPlanned, 56 + 64 + 61);
  assert.equal(m.totalDelivered, 62 + 69 + 56);
  assert.equal(m.velocity, (62 + 69 + 56) / 3);
  assert.equal(m.bugsRate.bugsOpened, 5);
  assert.equal(m.bugsRate.rate, (5 / 187) * 100);
});

test('sprintRange: Fim antes do Inicio ou sprint inexistente retorna null; Inicio = Fim vale 1 sprint', () => {
  assert.equal(C.sprintRange(sprintRows, 's35', 's33'), null);
  assert.equal(C.sprintRange(sprintRows, 's33', 'nao-existe'), null);
  assert.equal(C.sprintRangeMetrics(sprintRows, 's34', 's34').count, 1);
});

test('selectableSprints so lista sprints ativas e com pontos cadastrados', () => {
  assert.deepEqual(C.selectableSprints(sprintRows).map((r) => r.id), ['s32', 's33', 's34', 's35']);
});

// ---------------------------------------------------------------------------
// Resumo Executivo segmentado (Automacao / Bugs / Agilidade)
// ---------------------------------------------------------------------------
test('Resumo Executivo traz as 3 secoes: Automacao, Bugs e Agilidade', () => {
  const s = C.buildExecutiveSummary(
    [{ month: 'Jun', planned: 6, realized: 5, homologated: 5, active: true }, { month: 'Jul', planned: 13, realized: 6, homologated: 5, active: true }],
    sprintRows.map((r, i) => ({ ...r, endDate: `2026-07-1${i}`, bugsResolved: 1 }))
  );
  assert.deepEqual(s.sections.map((x) => x.key), ['automacao', 'bugs', 'agilidade']);
  assert.ok(!/NaN|Infinity|undefined/.test(JSON.stringify(s.sections)));
});

test('Resumo Executivo informa "Não houve crescimento" quando os valores se repetem', () => {
  const flat = [{ month: 'Jun', planned: 10, realized: 5, homologated: 5, active: true }, { month: 'Jul', planned: 10, realized: 5, homologated: 5, active: true }];
  const auto = C.buildSummarySections(flat, [])[0];
  assert.match(auto.metrics[0].trend.text, /Não houve crescimento/);
  assert.match(auto.conclusion, /Não houve crescimento/);
});

test('Resumo Executivo: secao de Agilidade respeita o Filtro de Sprints', () => {
  const ag = C.buildSummarySections([], sprintRows, { sprintStartId: 's33', sprintEndId: 's35' })[2];
  assert.match(ag.period, /Sprint 33 a Sprint 35 \(3 sprints · filtro aplicado\)/);
  assert.equal(ag.metrics[0].value, '187 / 181');
});

// ---------------------------------------------------------------------------
// KPI1 - dados de exibicao do card (formula original preservada)
// ---------------------------------------------------------------------------
test('kpi1Display: criadas no mes, planejado do mes e mes anterior (ex: 7 de 9, anterior 2)', () => {
  const rows = [
    { month: 'Jun', planned: 6, realized: 5, active: true },
    { month: 'Jul', planned: 13, realized: 7, active: true },
    { month: 'Ago', planned: 22, realized: 14, active: true },
  ];
  const d = C.kpi1Display(rows);
  assert.equal(d.created, 7);
  assert.equal(d.prevCreated, 2);
  assert.equal(d.plannedMonth, 9);
  assert.equal(d.created, C.kpi1MonthlyDelta(rows).delta); // mesmo valor do KPI1
});

test('kpi1Display: mes sem novo planejado retorna plannedMonth = 0', () => {
  const d = C.kpi1Display([
    { month: 'Jul', planned: 13, realized: 7, active: true },
    { month: 'Ago', planned: 22, realized: 10, active: true },
    { month: 'Set', planned: 22, realized: 13, active: true },
  ]);
  assert.equal(d.plannedMonth, 0);
  assert.equal(d.created, 3);
});

// ---------------------------------------------------------------------------
// Metas e scorecard da squad
// ---------------------------------------------------------------------------
test('targetStatus: maior e melhor (>= meta verde, >= 90% amarelo, abaixo vermelho)', () => {
  assert.equal(C.targetStatus(90, 90, true), 'good');
  assert.equal(C.targetStatus(82, 90, true), 'warn');
  assert.equal(C.targetStatus(70, 90, true), 'bad');
  assert.equal(C.targetStatus(null, 90, true), 'none');
});

test('targetStatus: menor e melhor (backlog/taxa de bugs)', () => {
  assert.equal(C.targetStatus(5, 5, false), 'good');
  assert.equal(C.targetStatus(6, 5, false), 'warn');
  assert.equal(C.targetStatus(9, 5, false), 'bad');
  assert.equal(C.targetStatus(1, 0, false), 'warn');
});

test('resolveTargets usa a meta sugerida quando o campo esta vazio', () => {
  const t = C.resolveTargets({ delivery: 85, health: '' });
  assert.equal(t.delivery, 85);
  assert.equal(t.health, C.DEFAULT_TARGETS.health);
});

test('squadScorecard usa as mesmas formulas dos cards (2 ultimas sprints, backlog, acumulado)', () => {
  const automation = [
    { month: 'Jul', planned: 13, realized: 7, homologated: 7, active: true },
    { month: 'Ago', planned: 22, realized: 10, homologated: 9, active: true },
  ];
  const squad = sprintRows.map((r, i) => ({ ...r, endDate: `2026-07-1${i}`, bugsResolved: 1, bugsCancelled: 0 }));
  const sc = C.squadScorecard(automation, squad, { backlog: 0 });
  const agg = C.lastSprintsAggregate(squad, 2);
  assert.equal(sc.items.delivery.value, (agg.totalDelivered / agg.totalPlanned) * 100);
  assert.equal(sc.items.automationPct.value, (10 / 22) * 100);
  assert.equal(sc.items.health.value, (9 / 10) * 100);
  // backlog = abertos - resolvidos - cancelados (todas as sprints ativas com bug)
  const bugRows = C.filledSquadBugRows(squad);
  const expectedBacklog = bugRows.reduce((a, r) => a + (C.toNum(r.bugsOpened) || 0), 0)
    - bugRows.reduce((a, r) => a + (C.toNum(r.bugsResolved) || 0), 0);
  assert.equal(sc.items.backlog.value, expectedBacklog);
  assert.equal(sc.items.backlog.target, 0);
  assert.equal(sc.headline.length, 4);
});

test('backlogSeries acumula Abertos - Resolvidos - Cancelados e termina igual ao Backlog Atual', () => {
  const squad = [
    { sprint: 'S1', bugsOpened: 5, bugsResolved: 2, bugsCancelled: 1, active: true },
    { sprint: 'S2', bugsOpened: '', bugsResolved: '', bugsCancelled: '', active: true },
    { sprint: 'S3', bugsOpened: 3, bugsResolved: 4, bugsCancelled: 0, active: true },
  ];
  assert.deepEqual(C.backlogSeries(squad).map((p) => p.value), [2, null, 1]);
});
