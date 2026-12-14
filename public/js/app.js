// ============================================================================
// app.js - estado da aplicacao, renderizacao e interacoes.
// ============================================================================

const AREA_NAMES = ['Financing', 'Channels', 'After Sales', 'Consortium & Insurance', 'Small Projects', 'Autbank Packages Control'];
const MONTH_CYCLE = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const DEFAULT_KPI_CONFIG = {
  kpi1: {
    title: 'Crescimento Mensal da Automação',
    description: 'Automações criadas no mês, comparadas ao planejado do mês e ao mês anterior.',
    type: 'Mensal',
  },
  kpi3: {
    title: 'Eficiência vs Planejamento Mensal',
    description: 'Diferença, em pontos percentuais, da eficiência (Realizado ÷ Planejado) do mês atual em relação ao mês anterior.',
    type: 'Geral',
  },
  kpi5: {
    title: 'Taxa de Abertura de Bugs por Sprint',
    description: 'Diferença de bugs abertos entre a sprint mais recente e a sprint anterior (quantos a mais ou a menos).',
    type: 'Mensal',
  },
  kpi7: {
    title: 'Taxa Automação Homologadas',
    description: 'Percentual de cenários automatizados homologados (validados e funcionando) em relação ao total realizado no último mês.',
    type: 'Mensal',
  },
  kpi8: {
    title: 'Taxa Geral de Resolução de Bugs',
    description: 'Soma de todos os bugs abertos e todos os bugs resolvidos cadastrados na Tabela 3, de forma geral.',
    type: 'Geral',
  },
};

// Dados de exemplo, iguais aos da planilha original, usados apenas na primeira carga.
function defaultAutomationRows() {
  return [
    { month: 'Mar', flow: 3, planned: 30, realized: 10, homologated: 8, toAnalyze: 2, active: true },
    { month: 'Abr', flow: 4, planned: 32, realized: 15, homologated: 11, toAnalyze: 3, active: true },
    { month: 'Mai', flow: 4, planned: 35, realized: 16, homologated: 13, toAnalyze: 1, active: true },
    { month: 'Jun', flow: '', planned: '', realized: '', homologated: '', toAnalyze: '', active: true },
    { month: 'Jul', flow: '', planned: '', realized: '', homologated: '', toAnalyze: '', active: true },
  ];
}

/** Gera um id estavel no navegador para linhas sem chave natural (ex: sprints da Tabela 3) */
function makeId() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Ex-Tabela 2 (bugs), agora incorporada como colunas da Tabela 3 (Volumetria Squad)
const DEFAULT_SQUAD_BUGS_BY_AREA = {
  DIRECT: [ [2, 2], [9, 8] ],
  CBB:    [ [11, 8], [4, 8] ],
  PVP:    [ [6, 6], [13, 10] ],
  CS:     [ [6, 5], [6, 6] ],
  RFs:    [ [1, 1], [0, 0] ],
};

// Dados de exemplo para a Tabela 3 - Volumetria Squad (pontos + bugs da sprint)
function defaultSquadRows(areaName) {
  const bugsPairs = DEFAULT_SQUAD_BUGS_BY_AREA[areaName] || [];
  const sprints = [
    { startDate: '2026-06-01', endDate: '2026-06-14', sprint: 'Sprint 23', pointsPlanned: 40, pointsDelivered: 34 },
    { startDate: '2026-06-15', endDate: '2026-06-28', sprint: 'Sprint 24', pointsPlanned: 45, pointsDelivered: 42 },
  ];
  return sprints.map((s, idx) => {
    const pair = bugsPairs[idx];
    return {
      id: makeId(),
      ...s,
      bugsOpened: pair ? pair[0] : '',
      bugsResolved: pair ? pair[1] : '',
      bugsCancelled: '',
      active: true,
    };
  });
}

function buildDefaultState() {
  const data = {};
  AREA_NAMES.forEach((name) => {
    data[name] = {
      automation: defaultAutomationRows(),
      squad: defaultSquadRows(name),
      cycleTimeDays: 2,
      cycleTimeHours: 3,
      kpis: JSON.parse(JSON.stringify(DEFAULT_KPI_CONFIG)),
      targets: { ...window.KpiCalc.DEFAULT_TARGETS },
      lastUpdated: null,
    };
  });
  return { currentArea: AREA_NAMES[0], page: 'dashboard', data };
}

// Paleta com significado UNICO em todo o site:
//  azul claro = planejado · azul forte = realizado/entregue
//  laranja = bug aberto · verde-azulado = bug resolvido · cinza = cancelado
//  verde/amarelo/vermelho = SOMENTE status (meta, melhora/piora)
const COLORS = {
  plan: '#93c5fd',
  planLine: '#60a5fa',
  real: '#1d4ed8',
  bugOpen: '#f97316',
  bugResolved: '#0d9488',
  bugCancelled: '#94a3b8',
  backlog: '#ea580c',
  target: '#64748b',
  good: '#16a34a',
  bad: '#dc2626',
};

// ------------------------------- ESTADO GLOBAL ------------------------------
let state = buildDefaultState();
let areaIdByName = {}; // preenchido quando o Supabase esta configurado
let charts = { automation: null, bugs: null, backlog: null, agility: null };

/** Controla se titulo/descricao dos KPIs estao editaveis (fica travado por padrao) */
let kpiEditMode = false;

/**
 * VISAO DIRETORIA: aberta pelo link com "?modo=diretoria" (ex: https://controle-kpis.netlify.app/?modo=diretoria).
 * Somente leitura: sem Cadastro, sem Editar KPIs, sem Salvar, e nada e gravado (Supabase ou navegador).
 * Nao e controle de acesso: o link normal continua aberto e editavel como antes.
 */
const MODO_DIRETORIA = (() => {
  try { return new URLSearchParams(window.location.search).get('modo') === 'diretoria'; } catch (e) { return false; }
})();

// -------------------------------- HELPERS ------------------------------------
const { toNum, isNum } = window.KpiCalc;

function formatPercent(v, { signed = false, fallback = '—', decimals = 1 } = {}) {
  if (v === null || v === undefined || Number.isNaN(v)) return fallback;
  const formatted = new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(v);
  return signed && v > 0 ? `+${formatted}` : formatted;
}

/** Formata uma diferenca em PONTOS PERCENTUAIS (o valor ja esta na escala 0-100, nao 0-1) */
function formatPP(v, { decimals = 2, fallback = '—' } = {}) {
  if (v === null || v === undefined || Number.isNaN(v)) return fallback;
  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(v));
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}${formatted} p.p.`;
}

/** Formata uma diferenca inteira com sinal (ex: +15, -3) */
function formatSignedInt(v, { fallback = '—' } = {}) {
  if (v === null || v === undefined || Number.isNaN(v)) return fallback;
  const sign = v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}${formatInt(Math.abs(v))}`;
}

function formatInt(v) {
  return new Intl.NumberFormat('pt-BR').format(v || 0);
}

function trendArrow(value) {
  const t = window.KpiCalc.trend(value);
  if (t === 'up') return { symbol: '▲', cls: 'up' };
  if (t === 'down') return { symbol: '▼', cls: 'down' };
  return { symbol: '■', cls: 'neutral' };
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => { toast.className = 'toast'; }, 3200);
}

function currentAreaData() {
  if (!state.data[state.currentArea]) {
    // rede de seguranca: currentArea aponta para uma area que nao existe mais
    // (ex: cache antigo de antes de uma renomeacao) - cai para a primeira area valida
    state.currentArea = AREA_NAMES.find((name) => state.data[name]) || AREA_NAMES[0];
  }
  return state.data[state.currentArea];
}

function updateConnectionStatus(kind, text) {
  const el = document.getElementById('connectionStatus');
  if (!el) return;
  el.textContent = text;
  el.className = `connection-status ${kind}`;
}

// -------------------------------- PERSISTENCIA --------------------------------
/** Garante que toda area atual (AREA_NAMES) tenha uma entrada em state.data,
 *  mesmo que o cache local seja de antes de uma renomeacao de areas. */
function repairAreaData() {
  AREA_NAMES.forEach((name) => {
    if (!state.data[name]) {
      state.data[name] = {
        automation: defaultAutomationRows(),
        squad: defaultSquadRows(name),
        cycleTimeDays: '',
        cycleTimeHours: '',
        kpis: JSON.parse(JSON.stringify(DEFAULT_KPI_CONFIG)),
      };
    }
    if (!state.data[name].targets) state.data[name].targets = { ...window.KpiCalc.DEFAULT_TARGETS };
  });
  if (!AREA_NAMES.includes(state.currentArea)) {
    state.currentArea = AREA_NAMES[0];
  }
}

async function loadInitialData() {
  // Rede de seguranca: se a ultima sessao deixou alteracoes locais que ainda
  // nao foram confirmadas no Supabase (ex: aba fechada antes do autosave
  // terminar), usamos essas alteracoes agora e tentamos sincroniza-las,
  // em vez de deixar o fetch do servidor sobrescreve-las silenciosamente.
  const localBeforeFetch = window.DataStore.localLoad();
  if (!MODO_DIRETORIA && localBeforeFetch && localBeforeFetch.__dirty && window.DataStore.IS_SUPABASE_CONFIGURED) {
    state = localBeforeFetch;
    repairAreaData();
    updateConnectionStatus('local', 'Sincronizando alterações pendentes…');
    const synced = await persistState({ silent: true });
    if (!synced) {
      updateConnectionStatus('error', 'Alterações pendentes salvas apenas localmente — verifique sua conexão');
    }
    return;
  }

  if (window.DataStore.IS_SUPABASE_CONFIGURED) {
    try {
      const remote = await window.DataStore.fetchAllData();
      if (remote) {
        hydrateStateFromSupabase(remote);
        repairAreaData();
        updateConnectionStatus('ok', 'Conectado ao Supabase');
        return;
      }
    } catch (err) {
      console.error(err);
      updateConnectionStatus('error', 'Falha ao conectar ao Supabase — usando dados locais');
      showToast('Não foi possível conectar ao Supabase. Usando dados salvos localmente. Suas próximas edições continuam seguras no navegador.', 'error');
    }
  } else {
    updateConnectionStatus('local', 'Supabase não configurado — modo local (localStorage)');
  }

  const local = localBeforeFetch || window.DataStore.localLoad();
  if (local) state = local;
  repairAreaData();
}

function hydrateStateFromSupabase(remote) {
  const { areas, automation, squad, kpiConfigs } = remote;
  areaIdByName = {};
  const cycleTimeByName = {};
  const targetsByName = {};
  areas.forEach((a) => {
    areaIdByName[a.name] = a.id;
    cycleTimeByName[a.name] = { days: a.cycle_time_days ?? '', hours: a.cycle_time_hours ?? '' };
    targetsByName[a.name] = a.targets && typeof a.targets === 'object' ? a.targets : null;
  });
  // Data da ultima atualizacao de cada area = maior updated_at entre as linhas dela
  const lastUpdatedById = {};
  [...(automation || []), ...(squad || [])].forEach((r) => {
    if (!r.updated_at) return;
    if (!lastUpdatedById[r.area_id] || r.updated_at > lastUpdatedById[r.area_id]) lastUpdatedById[r.area_id] = r.updated_at;
  });
  const previousLocal = window.DataStore.localLoad();

  const data = {};
  AREA_NAMES.forEach((name) => {
    const areaId = areaIdByName[name];
    const autoRows = automation
      .filter((r) => r.area_id === areaId)
      .map((r) => ({
        month: r.month,
        flow: r.flow ?? '',
        planned: r.planned ?? '',
        realized: r.realized ?? '',
        homologated: r.homologated ?? '',
        toAnalyze: r.to_analyze ?? '',
        active: r.active !== false,
      }));
    const squadRows = (squad || [])
      .filter((r) => r.area_id === areaId)
      .map((r) => ({
        id: r.id,
        startDate: r.start_date ?? '',
        endDate: r.end_date ?? '',
        sprint: r.sprint ?? '',
        pointsPlanned: r.points_planned ?? '',
        pointsDelivered: r.points_delivered ?? '',
        bugsOpened: r.bugs_opened ?? '',
        bugsResolved: r.bugs_resolved ?? '',
        bugsCancelled: r.bugs_cancelled ?? '',
        active: r.active !== false,
      }));

    const kpis = JSON.parse(JSON.stringify(DEFAULT_KPI_CONFIG));
    kpiConfigs
      // ignora KPIs trimestrais que possam ter ficado salvos no banco de uma versao anterior
      .filter((k) => k.area_id === areaId && DEFAULT_KPI_CONFIG[k.kpi_key])
      .forEach((k) => {
        kpis[k.kpi_key] = { title: k.title, description: k.description, type: k.kpi_type };
      });

    data[name] = {
      automation: autoRows.length ? autoRows : defaultAutomationRows(),
      squad: squadRows.length ? squadRows : defaultSquadRows(name),
      cycleTimeDays: cycleTimeByName[name] ? cycleTimeByName[name].days : '',
      cycleTimeHours: cycleTimeByName[name] ? cycleTimeByName[name].hours : '',
      kpis,
      // Sem a coluna "targets" no banco (migration nao rodada) usa as metas guardadas localmente
      targets: targetsByName[name]
        || (previousLocal && previousLocal.data && previousLocal.data[name] && previousLocal.data[name].targets)
        || { ...window.KpiCalc.DEFAULT_TARGETS },
      lastUpdated: lastUpdatedById[areaId] || null,
    };
  });

  const safeCurrentArea = AREA_NAMES.includes(state.currentArea) ? state.currentArea : AREA_NAMES[0];
  state = { currentArea: safeCurrentArea, page: state.page || 'dashboard', data };
}

let autosaveTimer = null;
let autosaveInFlight = false;

/**
 * Chamada apos QUALQUER edicao (tabela, titulo/descricao de KPI, adicionar/
 * remover mes, duplicar estrutura). Salva no localStorage imediatamente
 * (rede de seguranca instantanea) e agenda uma gravacao no Supabase pouco
 * depois, para nao disparar uma chamada de rede a cada tecla digitada.
 */
function scheduleAutosave() {
  if (MODO_DIRETORIA) return; // Visao Diretoria: somente leitura, nunca grava
  state.__dirty = true; // marca que ha alteracoes ainda nao confirmadas no Supabase
  if (!window.DataStore.IS_SUPABASE_CONFIGURED) {
    // modo local: a "ultima atualizacao" e o momento desta edicao
    if (state.data[state.currentArea]) state.data[state.currentArea].lastUpdated = new Date().toISOString();
    renderUpdatedAt();
  }
  window.DataStore.localSave(state); // rede de seguranca imediata, sempre

  if (!window.DataStore.IS_SUPABASE_CONFIGURED) return;

  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(async () => {
    if (autosaveInFlight) { scheduleAutosave(); return; } // tenta de novo depois
    autosaveInFlight = true;
    try {
      await persistState({ silent: true });
    } finally {
      autosaveInFlight = false;
    }
  }, 900);
}

/** Garante que temos o id de cada area antes de gravar; tenta buscar de novo se faltar. */
async function ensureAreaIds() {
  if (Object.keys(areaIdByName).length >= AREA_NAMES.length) return;
  const remote = await window.DataStore.fetchAllData();
  if (remote && remote.areas) {
    remote.areas.forEach((a) => { areaIdByName[a.name] = a.id; });
  }
}

async function persistState(opts = {}) {
  if (MODO_DIRETORIA) return true; // Visao Diretoria: somente leitura, nunca grava
  const { silent = false } = opts;
  window.DataStore.localSave(state); // rede de seguranca local, sempre grava primeiro

  if (window.DataStore.IS_SUPABASE_CONFIGURED) {
    try {
      await ensureAreaIds();

      const missing = AREA_NAMES.filter((name) => !areaIdByName[name]);
      if (missing.length) {
        throw new Error(
          `Área(s) não encontrada(s) no Supabase: ${missing.join(', ')}. ` +
          'Confirme se o script supabase/schema.sql foi executado no seu projeto.'
        );
      }

      let targetsMissingColumn = false;
      for (const name of AREA_NAMES) {
        const areaId = areaIdByName[name];
        const areaData = state.data[name];
        const result = await window.DataStore.saveAreaData(areaId, name, areaData.automation, areaData.squad, { days: areaData.cycleTimeDays, hours: areaData.cycleTimeHours }, areaData.kpis, areaData.targets);
        if (result && result.targetsMissingColumn) targetsMissingColumn = true;
      }
      const savedAt = new Date().toISOString();
      AREA_NAMES.forEach((name) => { state.data[name].lastUpdated = savedAt; });
      renderUpdatedAt();
      if (targetsMissingColumn && !persistState._warnedTargets) {
        persistState._warnedTargets = true;
        showToast('Metas salvas só neste navegador: rode a migration supabase/migration_metas_por_squad.sql para gravá-las no Supabase.', 'error');
      }

      // sincronizacao completa: nao ha mais nada pendente para reenviar
      state.__dirty = false;
      window.DataStore.localSave(state);

      updateConnectionStatus('ok', 'Conectado ao Supabase');
      if (!silent) showToast('Alterações salvas no Supabase com sucesso!', 'success');
      return true;
    } catch (err) {
      console.error(err);
      updateConnectionStatus('error', 'Falha ao salvar no Supabase — dados mantidos localmente');
      if (!silent) showToast('Erro ao salvar no Supabase. Alterações ficaram salvas localmente e serão reenviadas.', 'error');
      return false;
    }
  }

  const savedAt = new Date().toISOString();
  AREA_NAMES.forEach((name) => { state.data[name].lastUpdated = savedAt; });
  window.DataStore.localSave(state);
  renderUpdatedAt();
  if (!silent) showToast('Alterações salvas localmente (Supabase não configurado).', 'success');
  return true;
}

// -------------------------------- RENDER: TABS --------------------------------
function renderAreaTabs() {
  const nav = document.getElementById('areaTabs');
  nav.innerHTML = '';
  // Aba "Visao Geral": compara todas as squads (somente no Dashboard)
  const ov = document.createElement('button');
  ov.className = `area-tab area-tab-overview${state.view === 'overview' ? ' active' : ''}`;
  ov.textContent = 'Visão Geral';
  ov.addEventListener('click', () => {
    state.view = 'overview';
    if (state.page !== 'dashboard') setPage('dashboard');
    renderAreaTabs();
    applyView();
  });
  nav.appendChild(ov);

  AREA_NAMES.forEach((name) => {
    const btn = document.createElement('button');
    btn.className = `area-tab${state.view !== 'overview' && name === state.currentArea ? ' active' : ''}`;
    btn.textContent = name;
    btn.addEventListener('click', () => selectArea(name));
    nav.appendChild(btn);
  });
}

function selectArea(name) {
  state.currentArea = name;
  state.view = 'squad';
  renderAreaTabs();
  applyView();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Mostra a Visao Geral ou o dashboard da squad; botoes de squad ficam desativados na Visao Geral */
function applyView() {
  const overview = state.view === 'overview';
  const ovPanel = document.getElementById('overviewPanel');
  const squadDash = document.getElementById('squadDashboard');
  if (ovPanel) ovPanel.style.display = overview ? '' : 'none';
  if (squadDash) squadDash.style.display = overview ? 'none' : '';
  ['execSummaryBtn', 'editKpisBtn'].forEach((id) => {
    const b = document.getElementById(id);
    if (!b) return;
    b.disabled = overview;
    b.title = overview ? 'Selecione uma squad para usar esta opção' : '';
  });
  if (overview) renderOverview();
  else if (state.page === 'dashboard') { renderCharts(); renderKpis(); }
}

// ------------------------------ RENDER: METRIC CARDS --------------------------
function metricCard({ icon, iconCls, label, value, caption, valueCls = '', cardCls = '' }) {
  return `
    <div class="metric-card ${cardCls}">
      <div class="metric-icon ${iconCls}">${icon}</div>
      <div class="metric-label">${label}</div>
      <div class="metric-value ${valueCls}">${value}</div>
      <div class="metric-caption">${caption}</div>
    </div>
  `;
}

function renderAutomationMetrics() {
  const { automation } = currentAreaData();
  const totals = window.KpiCalc.lastCumulativeTotals(automation);
  const overallPct = totals.planned ? totals.realized / totals.planned : 0;

  // Tendencia da Saude da Automacao: compara Homologadas do mes atual vs mes anterior
  const filledMonths = window.KpiCalc.filledAutomationRows(automation);
  let healthBadge = '';
  if (filledMonths.length >= 2) {
    const lastH = toNum(filledMonths[filledMonths.length - 1].homologated) || 0;
    const prevH = toNum(filledMonths[filledMonths.length - 2].homologated) || 0;
    const diff = lastH - prevH;
    const tip = 'Automações homologadas a mais/a menos que no mês anterior';
    if (diff > 0) healthBadge = `<span class="metric-trend up" title="${tip}">▲ +${formatInt(diff)}</span> `;
    else if (diff < 0) healthBadge = `<span class="metric-trend down" title="${tip}">▼ ${formatInt(diff)}</span> `;
    else healthBadge = `<span class="metric-trend neutral" title="${tip}">■ +0</span> `;
  }

  const lastMonthName = filledMonths.length ? filledMonths[filledMonths.length - 1].month : null;
  const accCaption = lastMonthName ? `📅 Acumulado até ${lastMonthName}` : 'Sem meses cadastrados';
  const healthRate = totals.realized ? Math.min(totals.homologated / totals.realized, 1) : null;
  const cards = [
    metricCard({ icon: '📋', iconCls: 'blue', label: 'Total Automações planejadas', value: formatInt(totals.planned), caption: accCaption }),
    metricCard({ icon: '✅', iconCls: 'blue', label: 'Total Automações Realizadas', value: formatInt(totals.realized), caption: accCaption }),
    metricCard({ icon: '%', iconCls: 'blue', label: '% Geral automatizado realizado', value: formatPercent(overallPct), caption: `do planejado · ${accCaption}` }),
    // Saude: mesma unidade (%) e mesma base do medidor "Saude das Automacoes"
    metricCard({
      icon: '🛡️',
      iconCls: 'green',
      label: 'Saúde da Automação',
      value: `${healthBadge}${healthRate === null ? '—' : formatPercent(healthRate)}`,
      caption: `${formatInt(totals.homologated)} de ${formatInt(totals.realized)} homologadas${lastMonthName ? ` · 📅 ${lastMonthName}` : ''}`,
      cardCls: 'tint-green',
    }),
  ];
  document.getElementById('automationMetrics').innerHTML = cards.join('');
}

function renderBugsMetrics() {
  const { squad } = currentAreaData();
  const filled = window.KpiCalc.filledSquadBugRows(squad);
  const totalOpened = filled.reduce((a, r) => a + (toNum(r.bugsOpened) || 0), 0);
  const totalResolved = filled.reduce((a, r) => a + (toNum(r.bugsResolved) || 0), 0);
  const totalCancelled = (squad || [])
    .filter((r) => window.KpiCalc.isRowActive(r))
    .reduce((a, r) => a + (toNum(r.bugsCancelled) || 0), 0);
  const backlog = totalOpened - totalResolved - totalCancelled;
  const period = filled.length
    ? `📅 Todas as sprints (${filled.length}) · até ${filled[filled.length - 1].sprint || 'a mais recente'}`
    : 'Sem sprints com bugs cadastrados';
  const sc = currentScorecard();

  const cards = [
    metricCard({ icon: '🐛', iconCls: 'orange', label: 'Total de Bugs Abertos', value: formatInt(totalOpened), caption: period }),
    metricCard({ icon: '✅', iconCls: 'teal', label: 'Total de Bugs Resolvidos', value: formatInt(totalResolved), caption: period }),
    metricCard({ icon: '🚫', iconCls: 'gray', label: 'Total de Bugs Cancelados', value: formatInt(totalCancelled), caption: period }),
    metricCard({
      icon: '⚠️',
      iconCls: sc.items.backlog.status === 'good' ? 'green' : sc.items.backlog.status === 'warn' ? 'orange' : 'red',
      label: 'Backlog Atual',
      value: formatInt(backlog),
      caption: `bugs pendentes · ${formatTarget(sc.items.backlog)}`,
    }),
  ];
  document.getElementById('bugsMetrics').innerHTML = cards.join('');
}

// ------------------------------ STATUS / METAS (helpers) ------------------------------
const STATUS_TEXT = { good: 'Na meta', warn: 'Perto da meta', bad: 'Fora da meta', none: 'Sem dados' };
const STATUS_ICON = { good: '●', warn: '▲', bad: '■', none: '○' };

function statusPill(status, text) {
  return `<span class="status-pill ${status}"><span class="status-pill-icon" aria-hidden="true">${STATUS_ICON[status]}</span>${escapeHtml(text || STATUS_TEXT[status])}</span>`;
}

/** Formata o valor de um indicador do scorecard (percentuais chegam de 0 a 100) */
function formatScoreValue(item) {
  if (item.value === null || item.value === undefined) return '—';
  if (item.key === 'backlog') return `${formatInt(item.value)} ${Math.abs(item.value) === 1 ? 'bug' : 'bugs'}`;
  if (item.key === 'bugRate') return formatPercent(item.value / 100, { decimals: 2 });
  return formatPercent(item.value / 100);
}

function formatTarget(item) {
  const op = item.higherIsBetter ? '≥' : '≤';
  if (item.key === 'backlog') return `Meta ${op} ${formatInt(item.target)} bugs`;
  return `Meta ${op} ${formatPercent(item.target / 100, { decimals: item.key === 'bugRate' ? 2 : 0 })}`;
}

function formatDateTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time}`;
}

function currentScorecard() {
  const d = currentAreaData();
  const { startId, endId } = currentSprintFilter();
  return window.KpiCalc.squadScorecard(d.automation, d.squad, d.targets, { sprintStartId: startId, sprintEndId: endId });
}

/** "Dados atualizados em ..." da squad atual (e o mais recente entre todas, na Visao Geral) */
function renderUpdatedAt() {
  const squadEl = document.getElementById('updatedAtText');
  if (squadEl) {
    const txt = formatDateTime(currentAreaData().lastUpdated);
    squadEl.textContent = txt ? `Dados atualizados em ${txt}` : 'Data de atualização indisponível';
  }
  const ovEl = document.getElementById('overviewUpdatedAt');
  if (ovEl) {
    const latest = AREA_NAMES.map((n) => state.data[n] && state.data[n].lastUpdated).filter(Boolean).sort().pop();
    const txt = formatDateTime(latest);
    ovEl.textContent = txt ? `Última atualização em ${txt}` : 'Data de atualização indisponível';
  }
}

// ------------------------------ FAIXA DE VEREDITO (topo do dashboard) ------------------------------
function renderVerdict() {
  const el = document.getElementById('verdictStrip');
  if (!el) return;
  const sc = currentScorecard();
  const overallText = sc.overall === 'good' ? 'Tudo na meta' : sc.overall === 'warn' ? 'Atenção' : sc.overall === 'bad' ? 'Fora da meta' : 'Sem dados';
  const summary = sc.evaluatedCount
    ? `${sc.onTarget} de ${sc.evaluatedCount} indicadores principais na meta`
    : 'Cadastre os dados para avaliar os indicadores';
  const tiles = sc.headline.map((i) => {
    let detail = '';
    if (i.key === 'automationPct' && i.planned) detail = `${formatInt(i.realized)} de ${formatInt(i.planned)} automações`;
    if (i.key === 'delivery' && i.planned) detail = `${formatInt(i.delivered)} de ${formatInt(i.planned)} pts`;
    if (i.key === 'backlog' && i.value !== null) detail = `${formatInt(i.totalOpened)} abertos · ${formatInt(i.totalResolved)} resolvidos · ${formatInt(i.totalCancelled)} cancelados`;
    if (i.key === 'health' && i.realized) detail = `${formatInt(i.homologated)} de ${formatInt(i.realized)} homologadas`;
    return `
      <div class="verdict-tile ${i.status}">
        <div class="verdict-tile-label">${escapeHtml(i.label)}</div>
        <div class="verdict-tile-value">${formatScoreValue(i)}</div>
        <div class="verdict-tile-status">${statusPill(i.status)}<span class="verdict-tile-target">${formatTarget(i)}</span></div>
        <div class="verdict-tile-detail">${escapeHtml(detail)}</div>
        <div class="verdict-tile-period">📅 ${escapeHtml(i.period)}</div>
      </div>`;
  }).join('');
  el.innerHTML = `
    <div class="verdict-head">
      <div>
        <h2 class="verdict-title">Como está a squad ${escapeHtml(state.currentArea)}</h2>
        <p class="verdict-sub">${escapeHtml(summary)} · <span id="updatedAtText"></span></p>
      </div>
      ${statusPill(sc.overall, overallText)}
    </div>
    <div class="verdict-grid">${tiles}</div>
  `;
  renderUpdatedAt();
}

// ------------------------------ VISAO GERAL (todas as squads) ------------------------------
function renderOverview() {
  const el = document.getElementById('overviewPanel');
  if (!el || state.view !== 'overview') return;
  const C = window.KpiCalc;
  const cols = [
    { key: 'automationPct', title: 'Automação', sub: '% do planejado' },
    { key: 'health', title: 'Saúde', sub: 'homologadas' },
    { key: 'delivery', title: 'Entrega', sub: '2 últimas sprints' },
    { key: 'velocity', title: 'Velocity', sub: 'pts/sprint' },
    { key: 'bugRate', title: 'Taxa de bugs', sub: 'sprint mais recente' },
    { key: 'backlog', title: 'Backlog', sub: 'bugs pendentes' },
    { key: 'resolution', title: 'Resolução', sub: 'todas as sprints' },
  ];
  const totals = { realized: 0, planned: 0, homologated: 0, hRealized: 0, delivered: 0, dPlanned: 0, backlog: 0, opened: 0, resolved: 0, hasBacklog: false };
  let goodCount = 0;
  const rows = AREA_NAMES.map((name) => {
    const d = state.data[name];
    const sc = C.squadScorecard(d.automation, d.squad, d.targets);
    const it = sc.items;
    totals.realized += it.automationPct.realized || 0;
    totals.planned += it.automationPct.planned || 0;
    totals.homologated += it.health.homologated || 0;
    totals.hRealized += it.health.realized || 0;
    totals.delivered += it.delivery.delivered || 0;
    totals.dPlanned += it.delivery.planned || 0;
    if (it.backlog.value !== null) { totals.backlog += it.backlog.value; totals.hasBacklog = true; }
    totals.opened += it.backlog.totalOpened || 0;
    totals.resolved += it.backlog.totalResolved || 0;
    if (sc.overall === 'good') goodCount += 1;
    const cells = cols.map((c) => {
      if (c.key === 'velocity') {
        const v = it.delivery.velocity;
        return `<td class="ov-cell"><span class="ov-value">${v === null || v === undefined ? '—' : formatInt(Math.round(v))}</span></td>`;
      }
      const item = it[c.key];
      return `<td class="ov-cell ${item.status}" title="${escapeHtml(formatTarget(item))} · ${escapeHtml(item.period)}"><span class="status-dot ${item.status}" aria-hidden="true"></span><span class="ov-value">${formatScoreValue(item)}</span><span class="sr-only">${STATUS_TEXT[item.status]}</span></td>`;
    }).join('');
    const score = sc.evaluatedCount ? `${sc.onTarget}/${sc.evaluatedCount}` : '—';
    return `
      <tr class="ov-row" data-area="${escapeHtml(name)}" tabindex="0" title="Abrir o dashboard da squad ${escapeHtml(name)}">
        <th scope="row" class="ov-squad">${escapeHtml(name)}</th>
        ${cells}
        <td class="ov-cell">${statusPill(sc.overall, score)}</td>
      </tr>`;
  }).join('');

  const pct = (a, b) => (b ? formatPercent(a / b) : '—');
  const totalRow = `
    <tr class="ov-total">
      <th scope="row">Total da área</th>
      <td>${pct(totals.realized, totals.planned)}</td>
      <td>${pct(totals.homologated, totals.hRealized)}</td>
      <td>${pct(totals.delivered, totals.dPlanned)}</td>
      <td>—</td>
      <td>—</td>
      <td>${totals.hasBacklog ? `${formatInt(totals.backlog)} bugs` : '—'}</td>
      <td>${pct(totals.resolved, totals.opened)}</td>
      <td></td>
    </tr>`;

  el.innerHTML = `
    <div class="verdict-head">
      <div>
        <h2 class="verdict-title">Visão Geral das squads</h2>
        <p class="verdict-sub">${goodCount} de ${AREA_NAMES.length} squads com todos os indicadores principais na meta · <span id="overviewUpdatedAt"></span></p>
      </div>
    </div>
    <div class="ov-legend">${statusPill('good')} ${statusPill('warn')} ${statusPill('bad')} <span class="ov-legend-hint">Cada squad é comparada com as próprias metas. Clique em uma linha para abrir o dashboard da squad.</span></div>
    <div class="table-scroll">
      <table class="ov-table">
        <thead>
          <tr>
            <th scope="col">Squad</th>
            ${cols.map((c) => `<th scope="col">${c.title}<span class="ov-th-sub">${c.sub}</span></th>`).join('')}
            <th scope="col">Na meta<span class="ov-th-sub">principais</span></th>
          </tr>
        </thead>
        <tbody>${rows}${totalRow}</tbody>
      </table>
    </div>
  `;
  el.querySelectorAll('.ov-row').forEach((tr) => {
    const open = () => selectArea(tr.dataset.area);
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  renderUpdatedAt();
}

// ------------------------------ METAS (Cadastro) ------------------------------
function renderTargetsCard() {
  const grid = document.getElementById('targetsGrid');
  if (!grid) return;
  const C = window.KpiCalc;
  const saved = currentAreaData().targets || {};
  grid.innerHTML = Object.keys(C.DEFAULT_TARGETS).map((k) => {
    const def = C.TARGET_DEFS[k];
    const op = def.higherIsBetter ? 'mínimo' : 'máximo';
    const value = saved[k] ?? '';
    return `
      <label class="target-field">
        <span class="target-label">${escapeHtml(def.label)}</span>
        <span class="target-input-row">
          <input type="number" min="0" step="${k === 'bugRate' ? '0.5' : '1'}" class="target-input" data-target-key="${k}" value="${escapeHtml(value)}" placeholder="${C.DEFAULT_TARGETS[k]}" />
          <span class="target-unit">${def.unit === '%' ? '%' : 'bugs'}</span>
        </span>
        <span class="target-help">${op} · sugerida: ${C.DEFAULT_TARGETS[k]}${def.unit === '%' ? '%' : ''}</span>
      </label>`;
  }).join('');
  grid.querySelectorAll('.target-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      let v = e.target.value;
      if (v !== '' && Number(v) < 0) {
        showToast('Não é permitido usar números negativos.', 'error');
        v = '0';
        e.target.value = '0';
      }
      const targets = currentAreaData().targets || (currentAreaData().targets = {});
      targets[e.target.dataset.targetKey] = v === '' ? '' : Number(v);
      scheduleAutosave();
    });
  });
}

function applyTargetsToAllAreas() {
  const source = { ...(currentAreaData().targets || {}) };
  AREA_NAMES.forEach((name) => { state.data[name].targets = { ...source }; });
  scheduleAutosave();
  showToast('Metas aplicadas a todas as squads.', 'success');
}

// ------------------------------ FILTRO DE SPRINTS (Agilidade) ------------------------------
// Guardado por squad, so na tela (nao vai para o Supabase). Sem filtro = regra original (2 ultimas sprints).
const sprintFilters = {};

function currentSprintFilter() {
  return sprintFilters[state.currentArea] || { startId: '', endId: '' };
}

/** Retorna o intervalo ativo (com metricas) ou null se o filtro nao estiver completo/valido */
function activeSprintRange() {
  const { startId, endId } = currentSprintFilter();
  if (!startId || !endId) return null;
  return window.KpiCalc.sprintRangeMetrics(currentAreaData().squad, startId, endId);
}

function renderSprintFilter() {
  const box = document.getElementById('sprintFilter');
  if (!box) return;
  const list = window.KpiCalc.selectableSprints(currentAreaData().squad);
  const filter = currentSprintFilter();

  // Se uma sprint selecionada deixou de existir (removida/desmarcada), limpa o filtro
  const ids = list.map((r) => String(r.id));
  if ((filter.startId && !ids.includes(String(filter.startId))) || (filter.endId && !ids.includes(String(filter.endId)))) {
    sprintFilters[state.currentArea] = { startId: '', endId: '' };
    return renderSprintFilter();
  }

  const startIdx = filter.startId ? ids.indexOf(String(filter.startId)) : -1;
  const option = (r, selectedId) => `<option value="${escapeHtml(r.id)}" ${String(r.id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(r.sprint || '—')}</option>`;
  const startOptions = list.map((r) => option(r, filter.startId)).join('');
  // Sprint Fim so lista sprints a partir da Sprint Inicio (nunca anterior a ela)
  const endOptions = list.slice(Math.max(0, startIdx)).map((r) => option(r, filter.endId)).join('');

  box.innerHTML = `
    <span class="sprint-filter-label">Sprints</span>
    <select id="sprintStart" title="Sprint de início" ${list.length ? '' : 'disabled'}>
      <option value="">Início</option>${startOptions}
    </select>
    <span class="sprint-filter-sep">até</span>
    <select id="sprintEnd" title="Sprint fim" ${filter.startId ? '' : 'disabled'}>
      <option value="">Fim</option>${endOptions}
    </select>
    ${filter.startId || filter.endId ? '<button type="button" class="sprint-filter-clear" id="sprintClear" title="Limpar filtro">✕</button>' : ''}
  `;

  const apply = (next) => {
    sprintFilters[state.currentArea] = next;
    renderAgilityMetrics();
    renderVerdict();
    if (state.page === 'dashboard') renderCharts();
  };

  document.getElementById('sprintStart').addEventListener('change', (e) => {
    const startId = e.target.value;
    let { endId } = currentSprintFilter();
    // Se a Fim ficou antes da nova Inicio, ela e limpa
    if (!startId || (endId && ids.indexOf(String(endId)) < ids.indexOf(String(startId)))) endId = '';
    apply({ startId, endId });
  });
  document.getElementById('sprintEnd').addEventListener('change', (e) => {
    apply({ startId: currentSprintFilter().startId, endId: e.target.value });
  });
  const clear = document.getElementById('sprintClear');
  if (clear) clear.addEventListener('click', () => apply({ startId: '', endId: '' }));
}

// ------------------- FILTRO DE SPRINTS dos graficos de Bugs -------------------
// Vale so para os graficos "Volumetria de Bugs por sprint" e "Evolucao do backlog de bugs".
// Guardado por squad, so na tela. Sem selecao = 5 ultimas sprints (terminando na ultima com bug cadastrado).
const BUG_CHART_DEFAULT_SPRINTS = 5;
const bugChartFilters = {};

function currentBugChartFilter() {
  return bugChartFilters[state.currentArea] || { startId: '', endId: '' };
}

/** Sprints que aparecem nos graficos de bugs (mesma lista/ordem usada pelos dois graficos) */
function bugChartSprints() {
  return (currentAreaData().squad || []).filter((r) => window.KpiCalc.isRowActive(r));
}

/** Intervalo [from, to] (indices em bugChartSprints) a exibir nos graficos */
function bugChartIndexRange() {
  const list = bugChartSprints();
  if (!list.length) return { from: 0, to: -1, isDefault: true };
  const ids = list.map((r) => String(r.id));
  const { startId, endId } = currentBugChartFilter();
  const i = startId ? ids.indexOf(String(startId)) : -1;
  const j = endId ? ids.indexOf(String(endId)) : -1;
  if (i >= 0 && j >= i) return { from: i, to: j, isDefault: false };
  if (i >= 0 && !endId) return { from: i, to: list.length - 1, isDefault: false }; // so Inicio: ate a ultima
  // Padrao: 5 ultimas, terminando na ultima sprint com dado de bug (ignora sprints futuras ainda vazias)
  const C = window.KpiCalc;
  let last = list.length - 1;
  while (last > 0 && !(C.isNum(list[last].bugsOpened) || C.isNum(list[last].bugsResolved) || C.isNum(list[last].bugsCancelled))) last -= 1;
  return { from: Math.max(0, last - BUG_CHART_DEFAULT_SPRINTS + 1), to: last, isDefault: true };
}

function renderBugChartFilter() {
  const box = document.getElementById('bugsChartFilter');
  if (!box) return;
  const list = bugChartSprints();
  const ids = list.map((r) => String(r.id));
  const filter = currentBugChartFilter();

  // Se uma sprint selecionada deixou de existir (removida/desmarcada), volta para o padrao
  if ((filter.startId && !ids.includes(String(filter.startId))) || (filter.endId && !ids.includes(String(filter.endId)))) {
    bugChartFilters[state.currentArea] = { startId: '', endId: '' };
    return renderBugChartFilter();
  }

  // Sem selecao, os combos ja mostram as 5 ultimas sprints (padrao)
  const range = bugChartIndexRange();
  const selStart = filter.startId || (range.to >= 0 ? ids[range.from] : '');
  const selEnd = filter.endId || (range.to >= 0 ? ids[range.to] : '');
  const startIdx = selStart ? ids.indexOf(String(selStart)) : -1;
  const option = (r, selectedId) => `<option value="${escapeHtml(r.id)}" ${String(r.id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(r.sprint || '—')}</option>`;
  const startOptions = list.map((r) => option(r, selStart)).join('');
  // Sprint Fim so lista sprints a partir da Sprint Inicio (nunca anterior a ela)
  const endOptions = list.slice(Math.max(0, startIdx)).map((r) => option(r, selEnd)).join('');

  box.innerHTML = `
    <span class="sprint-filter-label">Sprints dos gráficos</span>
    <select id="bugChartStart" title="Sprint de início" ${list.length ? '' : 'disabled'}>${startOptions}</select>
    <span class="sprint-filter-sep">até</span>
    <select id="bugChartEnd" title="Sprint fim" ${list.length ? '' : 'disabled'}>${endOptions}</select>
    ${range.isDefault
      ? `<span class="sprint-filter-hint">(${BUG_CHART_DEFAULT_SPRINTS} últimas)</span>`
      : '<button type="button" class="sprint-filter-clear" id="bugChartClear" title="Voltar para as 5 últimas sprints">✕</button>'}
  `;

  const apply = (next) => {
    bugChartFilters[state.currentArea] = next;
    if (state.page === 'dashboard') renderCharts();
  };

  document.getElementById('bugChartStart').addEventListener('change', (e) => {
    const startId = e.target.value;
    let endId = document.getElementById('bugChartEnd').value;
    // Se a Fim ficou antes da nova Inicio, a Fim passa a ser a propria Inicio
    if (ids.indexOf(String(endId)) < ids.indexOf(String(startId))) endId = startId;
    apply({ startId, endId });
  });
  document.getElementById('bugChartEnd').addEventListener('change', (e) => {
    apply({ startId: document.getElementById('bugChartStart').value, endId: e.target.value });
  });
  const clear = document.getElementById('bugChartClear');
  if (clear) clear.addEventListener('click', () => apply({ startId: '', endId: '' }));
}

/** Card "Taxa de Bugs Aberto por Sprint": N bug(s) > X,XX% de bugs na sprint */
function bugsRateCard(bugsRate, caption = 'de bugs na sprint') {
  if (!bugsRate || bugsRate.rate === null) {
    return metricCard({ icon: '🐞', iconCls: 'orange', label: 'Taxa de Bugs por Sprint', value: '—', caption: 'Dados insuficientes' });
  }
  const rateText = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(bugsRate.rate);
  const bugsLabel = `${formatInt(bugsRate.bugsOpened)} ${bugsRate.bugsOpened === 1 ? 'bug' : 'bugs'}`;
  const iconCls = bugsRate.rate <= 10 ? 'green' : bugsRate.rate <= 20 ? 'orange' : 'red';
  return metricCard({
    icon: '🐞',
    iconCls,
    label: 'Taxa de Bugs por Sprint',
    value: `${bugsLabel} · ${rateText}%`,
    caption,
  });
}

/** Card de Cycle Time: dois campos editaveis lado a lado (dias e horas), ex: "2d 3h" */
function cycleTimeCard({ days, hours }) {
  return `
    <div class="metric-card">
      <div class="metric-icon orange">⏱️</div>
      <div class="metric-label">Cycle Time</div>
      <div class="cycle-time-row">
        <input type="number" min="0" step="1" class="metric-value-input cycle-time-input" data-metric-field="cycleTimeDays" value="${days ?? ''}" placeholder="0" ${MODO_DIRETORIA ? 'readonly tabindex="-1"' : ''} />
        <span class="cycle-time-unit">d</span>
        <input type="number" min="0" step="1" class="metric-value-input cycle-time-input" data-metric-field="cycleTimeHours" value="${hours ?? ''}" placeholder="0" ${MODO_DIRETORIA ? 'readonly tabindex="-1"' : ''} />
        <span class="cycle-time-unit">h</span>
      </div>
      <div class="metric-caption">Dias e horas (editável)</div>
    </div>
  `;
}

function renderAgilityMetrics() {
  const { squad, cycleTimeDays, cycleTimeHours } = currentAreaData();
  renderSprintFilter();
  const range = activeSprintRange();

  // Sem filtro: regra original (2 ultimas sprints). Com filtro: mesmas regras no intervalo escolhido.
  const agg = range
    ? { totalPlanned: range.totalPlanned, totalDelivered: range.totalDelivered, variation: range.variation }
    : window.KpiCalc.lastSprintsAggregate(squad, 2);
  const vel = range ? range.velocity : window.KpiCalc.velocity(squad, 2);
  const bugsRate = range ? range.bugsRate : window.KpiCalc.bugsRatePerSprint(squad);

  const periodCaption = !range
    ? `📅 2 últimas sprints${(() => { const l = window.KpiCalc.selectableSprints(squad); return l.length >= 2 ? ` (${l[l.length - 2].sprint || '—'} e ${l[l.length - 1].sprint || '—'})` : ''; })()}`
    : range.count === 1
      ? `📅 ${range.rows[0].sprint || '—'} (1 sprint)`
      : `📅 ${range.rows[0].sprint || '—'} a ${range.rows[range.rows.length - 1].sprint || '—'} (${range.count} sprints)`;
  const lastSprintWithPoints = (() => {
    const l = (squad || []).filter((r) => window.KpiCalc.isRowActive(r) && r.endDate && window.KpiCalc.isNum(r.pointsDelivered)).slice().sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
    return l.length ? (l[l.length - 1].sprint || 'Sprint mais recente') : null;
  })();
  const bugsCaption = range ? `dos pontos entregues · ${periodCaption}` : `dos pontos entregues · 📅 ${lastSprintWithPoints || 'Sprint mais recente'}`;

  const ratio = agg.totalPlanned ? agg.totalDelivered / agg.totalPlanned : 0;
  let deliveryValue;
  let deliveryCaption;
  let deliveryIconCls;
  let deliveryValueCls = '';
  if (ratio > 1.0005) {
    deliveryValue = formatPercent(ratio - 1, { signed: true });
    deliveryCaption = `acima do planejado · ${periodCaption}`;
    deliveryIconCls = 'green';
    deliveryValueCls = 'positive'; // verde no texto SOMENTE quando esta acima do planejado
  } else {
    deliveryValue = formatPercent(ratio);
    deliveryCaption = `entregue do planejado · ${periodCaption}`;
    deliveryIconCls = ratio >= 0.8 ? 'green' : ratio >= 0.5 ? 'orange' : 'red';
  }

  const cards = [
    metricCard({ icon: '📌', iconCls: 'blue', label: 'Pontos Planejados', value: formatInt(agg.totalPlanned), caption: periodCaption }),
    metricCard({ icon: '✅', iconCls: 'green', label: 'Pontos Entregues', value: formatInt(agg.totalDelivered), caption: periodCaption }),
    metricCard({
      icon: '🎯',
      iconCls: deliveryIconCls,
      label: '% de Entrega',
      value: deliveryValue,
      caption: deliveryCaption,
      valueCls: deliveryValueCls,
    }),
    metricCard({ icon: '⚡', iconCls: 'blue', label: 'Velocity', value: vel === null ? '—' : `${formatInt(Math.round(vel))} <span class="metric-unit">pts/sprint</span>`, caption: `média de pontos entregues · ${periodCaption}` }),
    bugsRateCard(bugsRate, bugsCaption),
    cycleTimeCard({ days: cycleTimeDays, hours: cycleTimeHours }),
  ];
  document.getElementById('agilityMetrics').innerHTML = cards.join('');

  document.querySelectorAll('.cycle-time-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      let value = e.target.value;
      if (value !== '' && Number(value) < 0) {
        showToast('Não é permitido usar números negativos.', 'error');
        value = '0';
        e.target.value = '0';
      }
      currentAreaData()[e.target.dataset.metricField] = value;
      scheduleAutosave();
    });
  });
}

// ------------------------------- RENDER: CHARTS -------------------------------
let chartLibRetries = 0;

/** Plugin customizado: desenha o percentual no centro do doughnut (registrado uma unica vez) */
const centerTextPlugin = {
  id: 'centerText',
  afterDraw(chart) {
    const opts = chart.options.plugins && chart.options.plugins.centerText;
    if (!opts || !opts.text) return;
    const { ctx, chartArea } = chart;
    const { left, right, top, bottom } = chartArea;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "800 24px Manrope, Inter, sans-serif";
    ctx.fillStyle = opts.color || '#131a2b';
    ctx.fillText(opts.text, (left + right) / 2, (top + bottom) / 2 - 6);
    if (opts.subtext) {
      ctx.font = "600 11px Inter, sans-serif";
      ctx.fillStyle = '#6b7385';
      ctx.fillText(opts.subtext, (left + right) / 2, (top + bottom) / 2 + 14);
    }
    ctx.restore();
  },
};

/** Medidor "Saude das Automacoes" (substitui o grafico de rosca): mesmo dado, menos espaco */
function renderHealthMeter() {
  const el = document.getElementById('healthMeter');
  if (!el) return;
  const { automation } = currentAreaData();
  const monthly = window.KpiCalc.lastMonthHomologation(automation);
  const item = currentScorecard().items.health;
  if (!monthly || !monthly.realized) {
    el.innerHTML = '<div class="health-empty">Sem dados de automações realizadas.</div>';
    return;
  }
  const pct = Math.round(monthly.rate * 1000) / 10;
  const maintenance = Math.max(monthly.realized - monthly.homologated, 0);
  const targetPos = Math.min(Math.max(item.target, 0), 100);
  el.innerHTML = `
    <div class="health-value">${formatPercent(monthly.rate)}</div>
    <div class="health-sub">das automações realizadas estão homologadas · 📅 ${escapeHtml(item.period)}</div>
    <div class="health-bar" role="img" aria-label="Saúde ${formatPercent(monthly.rate)}, meta ${formatInt(item.target)}%">
      <div class="health-bar-fill ${item.status}" style="width:${Math.min(pct, 100)}%"></div>
      <div class="health-bar-target" style="left:${targetPos}%"><span>Meta ${formatInt(item.target)}%</span></div>
    </div>
    <div class="health-status">${statusPill(item.status)}</div>
    <div class="health-split">
      <div><span class="health-split-num">${formatInt(monthly.homologated)}</span><span class="health-split-label">homologadas (funcionando)</span></div>
      <div><span class="health-split-num ${maintenance ? 'warn' : ''}">${formatInt(maintenance)}</span><span class="health-split-label">exigem manutenção</span></div>
    </div>
  `;
}

function renderCharts() {
  const { automation, squad } = currentAreaData();

  renderHealthMeter(); // medidor em HTML (nao depende do Chart.js)

  const autoEl = document.getElementById('automationChart');
  const bugsEl = document.getElementById('bugsChart');
  const backlogEl = document.getElementById('backlogChart');
  const agilityEl = document.getElementById('agilityChart');
  if (!autoEl || !bugsEl || !backlogEl || !agilityEl) return; // canvas foi substituido pela mensagem de erro em uma tentativa anterior
  const autoWrap = autoEl.parentElement;
  const bugsWrap = bugsEl.parentElement;
  const backlogWrap = backlogEl.parentElement;
  const agilityWrap = agilityEl.parentElement;

  if (!window.Chart) {
    // Biblioteca de graficos ainda nao carregou (rede lenta) ou foi bloqueada
    // (ex: extensao/adblocker). Tenta novamente por alguns segundos antes de
    // desistir e avisar o usuario claramente, em vez de deixar em branco.
    if (chartLibRetries < 10) {
      chartLibRetries += 1;
      setTimeout(renderCharts, 400);
      return;
    }
    const msg = `
      <div style="display:flex;align-items:center;justify-content:center;height:100%;text-align:center;color:#dc2626;font-size:13px;padding:0 20px;">
        Não foi possível carregar a biblioteca de gráficos (Chart.js).<br />
        Verifique se algum bloqueador de anúncios/extensão está bloqueando scripts externos e recarregue a página.
      </div>`;
    autoWrap.innerHTML = msg;
    bugsWrap.innerHTML = msg;
    backlogWrap.innerHTML = msg;
    agilityWrap.innerHTML = msg;
    return;
  }

  const autoCtx = autoEl;
  const bugsCtx = bugsEl;
  const backlogCtx = backlogEl;
  const agilityCtx = agilityEl;

  if (charts.automation) charts.automation.destroy();
  if (charts.bugs) charts.bugs.destroy();
  if (charts.backlog) charts.backlog.destroy();
  if (charts.agility) charts.agility.destroy();

  // registra os plugins (uma unica vez) se carregaram
  if (window.ChartDataLabels && !window.__datalabelsRegistered) {
    Chart.register(window.ChartDataLabels);
    window.__datalabelsRegistered = true;
  }
  if (!window.__centerTextRegistered) {
    Chart.register(centerTextPlugin);
    window.__centerTextRegistered = true;
  }

  const dataLabelOptions = {
    anchor: 'end',
    align: 'top',
    offset: 4,
    clip: false, // evita que o rotulo da barra mais alta seja cortado pela borda do canvas
    color: '#374151',
    font: { weight: '700', size: 11 },
    display: (c) => c.dataset.data[c.dataIndex] !== null && c.dataset.data[c.dataIndex] !== undefined, // sprint sem dado: sem rotulo "0"
    formatter: (value) => formatInt(value),
  };

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 26 } },
    plugins: {
      legend: { display: false },
      datalabels: dataLabelOptions,
    },
    scales: {
      x: { grid: { display: false } },
      y: { beginAtZero: true, grace: '10%', grid: { color: '#eef0f6' } },
    },
  };

  // ------ Grafico de linhas: Planejado x Realizado ACUMULADO (Automacao) ------
  // Usa os valores acumulados exatamente como cadastrados na Tabela 1 (nenhum calculo novo).
  // Mes sem lancamento (vazio ou desmarcado) fica sem ponto, em vez de aparecer como zero.
  const cumulativeSeries = (field) => (automation || []).map((r) => (window.KpiCalc.isRowActive(r) && window.KpiCalc.isNum(r[field]) ? toNum(r[field]) : null));
  const cumPlanned = cumulativeSeries('planned');
  const cumRealized = cumulativeSeries('realized');
  const pendingAt = (i) => (cumPlanned[i] === null || cumRealized[i] === null ? null : cumPlanned[i] - cumRealized[i]);

  // Rotulo da diferenca (pendente) entre as duas linhas e aviso de "sem lancamento"
  const automationGapPlugin = {
    id: 'automationGap',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const m0 = chart.getDatasetMeta(0);
      const m1 = chart.getDatasetMeta(1);
      ctx.save();
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      cumPlanned.forEach((_, i) => {
        const pend = pendingAt(i);
        const a = m0.data[i];
        const b = m1.data[i];
        if (pend === null) {
          if (cumPlanned[i] === null && cumRealized[i] === null) {
            ctx.fillStyle = '#9aa1b2';
            ctx.textAlign = 'center';
            ctx.font = 'italic 11px Inter, system-ui, sans-serif';
            ctx.fillText('sem lançamento', chart.scales.x.getPixelForValue(i), chart.scales.y.getPixelForValue(0) - 8);
            ctx.font = '700 11px Inter, system-ui, sans-serif';
          }
          return;
        }
        if (pend === 0 || !a || !b) return;
        ctx.fillStyle = pend > 0 ? '#dc2626' : '#16a34a';
        ctx.textAlign = 'left';
        ctx.fillText(pend > 0 ? `−${formatInt(pend)}` : `+${formatInt(-pend)}`, a.x + 8, (a.y + b.y) / 2 + 4);
      });
      ctx.restore();
    },
  };

  charts.automation = new Chart(autoCtx, {
    type: 'line',
    data: {
      labels: automation.map((r) => r.month),
      datasets: [
        {
          label: 'Planejado acumulado',
          data: cumPlanned,
          borderColor: COLORS.planLine,
          borderDash: [6, 4],
          borderWidth: 2,
          pointRadius: 4,
          pointBackgroundColor: COLORS.planLine,
          tension: 0,
          spanGaps: false,
          fill: { target: '+1', above: 'rgba(220, 38, 38, 0.12)', below: 'rgba(22, 163, 74, 0.12)' },
        },
        {
          label: 'Realizado acumulado',
          data: cumRealized,
          borderColor: COLORS.real,
          borderWidth: 2,
          pointRadius: 4,
          pointStyle: 'rectRot',
          pointBackgroundColor: COLORS.real,
          tension: 0,
          spanGaps: false,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 26, right: 28 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        datalabels: {
          display: (c) => c.dataset.data[c.dataIndex] !== null,
          align: (c) => (c.datasetIndex === 0 ? 'top' : 'bottom'),
          anchor: 'center',
          offset: 6,
          clip: false,
          color: '#374151',
          font: { weight: '700', size: 11 },
          formatter: (value) => formatInt(value),
        },
        tooltip: {
          callbacks: {
            label: (c) => ` ${c.dataset.label}: ${c.parsed.y === null ? 'sem lançamento' : formatInt(c.parsed.y)}`,
            footer: (items) => {
              const pend = pendingAt(items[0].dataIndex);
              if (pend === null) return 'Sem lançamento';
              return pend > 0 ? `Pendente: ${formatInt(pend)}` : pend < 0 ? `Acima do planejado: ${formatInt(-pend)}` : 'Sem pendência';
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, grace: '10%', grid: { color: '#eef0f6' } },
      },
    },
    plugins: [automationGapPlugin],
  });

  // ------ Volumetria de bugs por sprint (sprint sem dado fica vazia, nao "0") ------
  // Filtro de sprints dos graficos de bugs (padrao: 5 ultimas). O backlog continua ACUMULADO desde a
  // primeira sprint: o calculo usa todas as sprints e so o trecho selecionado e exibido.
  renderBugChartFilter();
  const bugRange = bugChartIndexRange();
  const inBugRange = (_, i) => i >= bugRange.from && i <= bugRange.to;
  const activeBugRows = (squad || []).filter((r) => window.KpiCalc.isRowActive(r)).filter(inBugRange);
  const valOrNull = (v) => (window.KpiCalc.isNum(v) ? toNum(v) : null);
  // Datas da sprint (Data Inicio / Data Fim da Tabela 3). Eixo: "dd/mm–dd/mm" (compacto); tooltip: data completa.
  const isoParts = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-') : null);
  const shortDate = (iso) => { const p = isoParts(iso); return p ? `${p[2]}/${p[1]}` : null; };
  const fullDate = (iso) => { const p = isoParts(iso); return p ? `${p[2]}/${p[1]}/${p[0]}` : null; };
  const sprintPeriod = (r, fmt, sep) => {
    const a = fmt(r.startDate);
    const b = fmt(r.endDate);
    if (a && b) return `${a}${sep}${b}`;
    if (a) return `início ${a}`;
    if (b) return `fim ${b}`;
    return null;
  };
  const bugLabels = activeBugRows.map((r) => {
    const period = sprintPeriod(r, shortDate, '–');
    return period ? [r.sprint || '—', period] : (r.sprint || '—'); // 2 linhas: nome da sprint + periodo
  });
  charts.bugs = new Chart(bugsCtx, {
    type: 'bar',
    data: {
      labels: bugLabels,
      datasets: [
        { label: 'Abertos', data: activeBugRows.map((r) => valOrNull(r.bugsOpened)), backgroundColor: COLORS.bugOpen, borderRadius: 6 },
        { label: 'Resolvidos', data: activeBugRows.map((r) => valOrNull(r.bugsResolved)), backgroundColor: COLORS.bugResolved, borderRadius: 6 },
        { label: 'Cancelados', data: activeBugRows.map((r) => valOrNull(r.bugsCancelled)), backgroundColor: COLORS.bugCancelled, borderRadius: 6 },
      ],
    },
    options: {
      ...commonOptions,
      layout: { padding: { top: 40 } }, // espaco para o rotulo "escalonado" da barra mais alta
      plugins: {
        ...commonOptions.plugins,
        // Evita sobreposicao dos numeros (ex: "1616"): fonte um pouco menor e, quando a barra
        // de Resolvidos tem um vizinho com 2+ digitos, o rotulo dela sobe uma linha.
        datalabels: {
          ...commonOptions.plugins.datalabels,
          font: { weight: '700', size: 10 },
          offset: (c) => {
            if (c.datasetIndex !== 1) return 2;
            const i = c.dataIndex;
            const wide = (ds) => { const v = c.chart.data.datasets[ds].data[i]; return v !== null && v !== undefined && Math.abs(v) >= 10; };
            return wide(0) || wide(1) || wide(2) ? 15 : 2;
          },
        },
        tooltip: {
          callbacks: {
            // Titulo do tooltip: "Sprint 31" + "01/06/2026 a 14/06/2026"
            title: (items) => {
              const r = activeBugRows[items[0].dataIndex];
              const period = sprintPeriod(r, fullDate, ' a ');
              return period ? [r.sprint || '—', period] : (r.sprint || '—');
            },
          },
        },
      },
      scales: {
        ...commonOptions.scales,
        x: { ...commonOptions.scales.x, ticks: { autoSkip: false, font: { size: 10 }, lineHeight: 1.15 } },
      },
    },
  });

  // ------ Evolucao do backlog de bugs (acumulado sprint a sprint) x meta ------
  const series = window.KpiCalc.backlogSeries(squad).filter(inBugRange);
  const backlogTarget = window.KpiCalc.resolveTargets(currentAreaData().targets).backlog;
  charts.backlog = new Chart(backlogCtx, {
    type: 'line',
    data: {
      labels: series.map((p) => p.sprint),
      datasets: [
        {
          label: 'Backlog',
          data: series.map((p) => p.value),
          borderColor: COLORS.backlog,
          backgroundColor: 'rgba(234, 88, 12, 0.10)',
          fill: 'origin',
          borderWidth: 2,
          pointRadius: 4,
          pointBackgroundColor: COLORS.backlog,
          tension: 0,
          spanGaps: false,
        },
        {
          label: 'Meta',
          data: series.map(() => backlogTarget),
          borderColor: COLORS.target,
          borderDash: [4, 4],
          borderWidth: 1.5,
          pointRadius: 0,
          fill: false,
          datalabels: { display: false },
        },
      ],
    },
    options: {
      ...commonOptions,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        ...commonOptions.plugins,
        tooltip: {
          callbacks: {
            label: (c) => (c.datasetIndex === 1
              ? ` Meta: até ${formatInt(c.parsed.y)} bugs`
              : ` Backlog: ${c.parsed.y === null ? 'sem dado' : `${formatInt(c.parsed.y)} bugs`}`),
          },
        },
      },
    },
  });

  // ------ Gráfico de barras: Pontos Planejados x Pontos Entregues (Agilidade) ------
  let activeSquad = (squad || []).filter((r) => window.KpiCalc.isRowActive(r));
  // Filtro de Sprints: o grafico mostra apenas as sprints do intervalo selecionado
  const chartRange = activeSprintRange();
  if (chartRange) {
    const i = activeSquad.findIndex((r) => String(r.id) === String(chartRange.rows[0].id));
    const j = activeSquad.findIndex((r) => String(r.id) === String(chartRange.rows[chartRange.rows.length - 1].id));
    if (i >= 0 && j >= i) activeSquad = activeSquad.slice(i, j + 1);
  }

  const squadLabels = activeSquad.map((r) => r.sprint || '—');
  charts.agility = new Chart(agilityCtx, {
    type: 'bar',
    data: {
      labels: squadLabels,
      datasets: [
        { label: 'Planejados', data: activeSquad.map((r) => (window.KpiCalc.isNum(r.pointsPlanned) ? toNum(r.pointsPlanned) : null)), backgroundColor: COLORS.plan, borderRadius: 6 },
        { label: 'Entregues', data: activeSquad.map((r) => (window.KpiCalc.isNum(r.pointsDelivered) ? toNum(r.pointsDelivered) : null)), backgroundColor: COLORS.real, borderRadius: 6 },
      ],
    },
    options: commonOptions,
  });
}

// -------------------------------- RENDER: KPIs --------------------------------
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function kpiListItem(key, resultHtml) {
  const cfg = currentAreaData().kpis[key];
  const disabledAttr = kpiEditMode ? '' : 'disabled';
  return `
    <div class="kpi-list-item" data-kpi="${key}">
      <div class="kpi-list-header">
        <textarea class="kpi-title-input" rows="1" data-kpi-field="title" data-kpi="${key}" ${disabledAttr}>${escapeHtml(cfg.title)}</textarea>
        <span class="kpi-type-badge">${escapeHtml(cfg.type)}</span>
      </div>
      <textarea class="kpi-desc-input" rows="2" data-kpi-field="description" data-kpi="${key}" ${disabledAttr}>${escapeHtml(cfg.description)}</textarea>
      ${resultHtml}
    </div>
  `;
}

/** Faixa de cor para KPIs de taxa (0-100%): 0-50% vermelho, 51-80% laranja, 81-100% verde. */
/** Cor do KPI pelo status contra a META da squad (mesmas cores do veredito e da Visao Geral) */
function targetColorClass(key, ratePct) {
  const t = window.KpiCalc.resolveTargets(currentAreaData().targets);
  const def = window.KpiCalc.TARGET_DEFS[key];
  const st = window.KpiCalc.targetStatus(ratePct, t[key], def.higherIsBetter);
  return st === 'good' ? 'rate-green' : st === 'warn' ? 'rate-yellow' : st === 'bad' ? 'rate-red' : '';
}

function rateColorClass(rate) {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '';
  const pct = rate * 100;
  if (pct <= 50) return 'rate-red';
  if (pct <= 80) return 'rate-orange';
  return 'rate-green';
}

function renderKpis() {
  const { automation, squad } = currentAreaData();
  const C = window.KpiCalc;

  const kpi1 = C.kpi1MonthlyDelta(automation);
  const kpi3 = C.kpi3EfficiencyVariation(automation);
  const kpi5 = C.kpi5BugsOpenedTrend(squad);
  const kpi7 = C.kpi7MonthlyHomologationRate(automation);
  const kpi8 = C.bugsGeneralResolutionRate(squad);

  const automationBlocks = [];
  const bugBlocks = [];

  // Periodo explicito de cada KPI
  const months = C.filledAutomationRows(automation);
  const lastM = months[months.length - 1];
  const prevM = months[months.length - 2];
  const monthVs = lastM ? (prevM ? `${lastM.month} vs ${prevM.month}` : lastM.month) : null;
  const bugSprints = C.filledSquadBugRows(squad);
  const lastS = bugSprints[bugSprints.length - 1];
  const prevS = bugSprints[bugSprints.length - 2];
  const sprintVs = lastS ? (prevS ? `${lastS.sprint || 'Sprint mais recente'} vs ${prevS.sprint || 'anterior'}` : (lastS.sprint || 'Sprint mais recente')) : null;
  const periodTag = (txt) => (txt ? `<div class="kpi-period">📅 ${escapeHtml(txt)}</div>` : '');

  // KPI 1 — "7 automações criadas no mês ▲" / "7 de 9 planejadas (78%) · Mês anterior: 2"
  // (somente exibicao: a formula de kpi1MonthlyDelta nao mudou; o % fica no tooltip)
  {
    const d = C.kpi1Display(automation);
    let mainText;
    let phrase = '';
    let cls = '';
    let t = { symbol: '', cls: '' };
    let tooltip = '';
    if (!d) {
      mainText = '—';
      phrase = 'Dados insuficientes (cadastre pelo menos 2 meses)';
    } else {
      const n = d.created;
      const word = Math.abs(n) === 1 ? 'automação criada' : 'automações criadas';
      mainText = `${formatInt(n)} ${word} no mês`;

      // Seta e cor comparam com o que foi criado no mes anterior
      if (d.prevCreated !== null) {
        const diff = n - d.prevCreated;
        t = diff > 0 ? { symbol: '▲', cls: 'up' } : diff < 0 ? { symbol: '▼', cls: 'down' } : { symbol: '■', cls: 'neutral' };
        cls = diff > 0 ? 'positive' : diff < 0 ? 'negative' : '';
      }

      const parts = [];
      if (d.plannedMonth !== null && d.plannedMonth > 0) {
        const att = Math.round((n / d.plannedMonth) * 100);
        parts.push(`${formatInt(n)} de ${formatInt(d.plannedMonth)} planejadas (${att}%)`);
      } else if (d.plannedMonth === 0) {
        parts.push('Sem novas automações planejadas no mês');
      }
      if (d.prevCreated !== null) parts.push(`Mês anterior: ${formatInt(d.prevCreated)}`);
      phrase = parts.join(' · ');

      if (d.pct !== null) {
        const pctAbs = Math.round(Math.abs(d.pct) * 100);
        tooltip = `Variação vs mês anterior: ${pctAbs}% ${d.pct >= 0 ? 'maior' : 'menor'}`;
      }
    }
    automationBlocks.push(kpiListItem('kpi1', `
      <div class="kpi-list-value ${cls} kpi-list-value-wrap"${tooltip ? ` title="${escapeHtml(tooltip)}"` : ''}>
        ${mainText}
        ${t.symbol ? `<span class="kpi-trend ${t.cls}">${t.symbol}</span>` : ''}
      </div>
      ${phrase ? `<div class="kpi-phrase">${phrase}</div>` : ''}
      ${periodTag(monthVs)}
    `));
  }

  // KPI 3 (Geral) — variacao % da eficiencia (Realizado/Planejado) vs mes anterior
  {
    if (kpi3 === null) {
      automationBlocks.push(kpiListItem('kpi3', '<div class="kpi-list-value">—</div><div class="kpi-phrase">Dados insuficientes (planejado zero ou só 1 mês cadastrado)</div>'));
    } else {
      // Exibicao em PONTOS PERCENTUAIS (diferenca entre as duas eficiencias).
      // A formula do KPI3 nao mudou: a variacao relativa continua disponivel no tooltip.
      const pp = (kpi3.current - kpi3.previous) * 100;
      const t = trendArrow(kpi3.variation);
      const cls = kpi3.variation > 0.0005 ? 'positive' : kpi3.variation < -0.0005 ? 'negative' : '';
      const ppText = `${pp > 0 ? '+' : ''}${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(pp)} p.p.`;
      automationBlocks.push(kpiListItem('kpi3', `
        <div class="kpi-list-value ${cls}" title="Variação relativa: ${escapeHtml(formatPercent(kpi3.variation, { signed: true }))}">
          ${ppText}
          <span class="kpi-trend ${t.cls}">${t.symbol}</span>
        </div>
        <div class="kpi-phrase">${kpi3.status} · eficiência de ${formatPercent(kpi3.previous)} para ${formatPercent(kpi3.current)}</div>
        ${periodTag(monthVs)}
      `));
    }
  }

  // KPI 7 — taxa de automacoes homologadas (mensal): faixa de cor 0-50/51-80/81-100
  {
    const cls = kpi7 === null || kpi7 === undefined ? '' : targetColorClass('health', kpi7 * 100);
    automationBlocks.push(kpiListItem('kpi7', `
      <div class="kpi-list-value ${cls}">${formatPercent(kpi7)}</div>
      ${periodTag(lastM ? `Mês: ${lastM.month}` : null)}
    `));
  }

  // KPI 5 — diferenca de bugs abertos vs sprint anterior (nao mais o percentual como resultado principal)
  {
    if (!kpi5) {
      bugBlocks.push(kpiListItem('kpi5', '<div class="kpi-list-value">—</div><div class="kpi-phrase">Dados insuficientes (cadastre Bugs Abertos na Tabela 3)</div>'));
    } else if (kpi5.delta === null) {
      bugBlocks.push(kpiListItem('kpi5', `
        <div class="kpi-list-value">${formatInt(kpi5.opened)}</div>
        <div class="kpi-phrase">Sem sprint anterior para comparar</div>
        ${periodTag(sprintVs)}
      `));
    } else {
      const t = trendArrow(kpi5.delta);
      const cls = kpi5.delta <= 0 ? 'positive' : 'negative'; // menos bugs abertos = positivo
      const absDelta = Math.abs(kpi5.delta);
      const bugsWord = absDelta === 1 ? 'bug' : 'bugs';
      let phrase;
      if (kpi5.delta > 0) phrase = `${formatInt(absDelta)} ${bugsWord} a mais que a sprint anterior`;
      else if (kpi5.delta < 0) phrase = `${formatInt(absDelta)} ${bugsWord} abertos a menos que a sprint anterior`;
      else phrase = 'Igual à sprint anterior';

      // Percentual (kpi5.pct) continua calculado, mas nao e exibido no card (decisao do Andre)
      bugBlocks.push(kpiListItem('kpi5', `
        <div class="kpi-list-value ${cls}">
          ${formatSignedInt(kpi5.delta)} bugs
          <span class="kpi-trend ${t.cls}">${t.symbol}</span>
        </div>
        <div class="kpi-phrase">${phrase}</div>
        ${periodTag(sprintVs)}
      `));
    }
  }

  // KPI 8 — Taxa Geral de Resolucao de Bugs (soma de TODOS os bugs abertos/resolvidos na Tabela 3)
  {
    if (!kpi8) {
      bugBlocks.push(kpiListItem('kpi8', '<div class="kpi-list-value">—</div><div class="kpi-phrase">Dados insuficientes (cadastre Bugs Abertos/Resolvidos na Tabela 3)</div>'));
    } else {
      const cls = targetColorClass('resolution', kpi8.rate * 100);
      // % de cancelados sobre o total de bugs abertos (mesma base da taxa de resolucao), em amarelo
      const cancelPct = kpi8.totalOpened ? kpi8.totalCancelled / kpi8.totalOpened : null;
      const cancelPctTag = cancelPct === null
        ? ''
        : `<span class="kpi-cancel-pct" title="Bugs cancelados ÷ bugs abertos (${formatInt(kpi8.totalCancelled)} de ${formatInt(kpi8.totalOpened)})">${formatPercent(cancelPct)} cancelados</span>`;
      bugBlocks.push(kpiListItem('kpi8', `
        <div class="kpi-list-value ${cls}">${formatPercent(kpi8.rate)}${cancelPctTag}</div>
        <div class="kpi-phrase">Bugs abertos: ${formatInt(kpi8.totalOpened)} · Bugs resolvidos: ${formatInt(kpi8.totalResolved)} · Bugs cancelados: ${formatInt(kpi8.totalCancelled)}</div>
        ${periodTag(`Todas as sprints (${bugSprints.length})`)}
      `));
    }
  }

  document.getElementById('kpiListAutomation').innerHTML = automationBlocks.join('');
  document.getElementById('kpiListBugs').innerHTML = bugBlocks.join('');

  // eventos de edicao de titulo/descricao (resultado nunca e editavel)
  document.querySelectorAll('[data-kpi-field]').forEach((el) => {
    autoGrowTextarea(el);
    el.addEventListener('input', (e) => {
      const key = e.target.dataset.kpi;
      const field = e.target.dataset.kpiField;
      currentAreaData().kpis[key][field] = e.target.value;
      autoGrowTextarea(e.target);
      scheduleAutosave();
    });
  });
}

/** Ajusta a altura do textarea ao conteudo, garantindo que o texto do titulo/descricao apareca por inteiro. */
function autoGrowTextarea(el) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

// ------------------------------- RENDER: TABLES -------------------------------
function renderAutomationTable() {
  const rows = currentAreaData().automation;
  const tbody = document.querySelector('#automationTable tbody');
  tbody.innerHTML = rows.map((r, idx) => {
    const pct = window.KpiCalc.automationPercentage(r.planned, r.realized);
    const active = r.active !== false;
    return `
      <tr data-idx="${idx}" class="${active ? '' : 'row-inactive'}">
        <td><input type="checkbox" class="row-include-checkbox" data-table="automation" data-idx="${idx}" data-field="active" ${active ? 'checked' : ''} title="Incluir este mês nos cálculos" /></td>
        <td class="month-label">${r.month}</td>
        <td><input type="number" min="0" class="cell-input flow" data-table="automation" data-idx="${idx}" data-field="flow" value="${r.flow ?? ''}" placeholder="—" /></td>
        <td><input type="number" min="0" class="cell-input planned" data-table="automation" data-idx="${idx}" data-field="planned" value="${r.planned}" placeholder="—" /></td>
        <td><input type="number" min="0" class="cell-input realized" data-table="automation" data-idx="${idx}" data-field="realized" value="${r.realized}" placeholder="—" /></td>
        <td><input type="number" min="0" class="cell-input homologated" data-table="automation" data-idx="${idx}" data-field="homologated" value="${r.homologated ?? ''}" placeholder="—" title="Pode ser maior que Realizados (ex: homologação de itens de meses anteriores)" /></td>
        <td><input type="number" min="0" class="cell-input to-analyze" data-table="automation" data-idx="${idx}" data-field="toAnalyze" value="${r.toAnalyze ?? ''}" placeholder="—" /></td>
        <td class="pct-readonly">${formatPercent(pct)}</td>
        <td><button class="row-delete" data-remove="automation" data-idx="${idx}" title="Remover mês">✕</button></td>
      </tr>
    `;
  }).join('');
  populateMonthPicker('automationMonthPicker', rows);
}

function renderSquadTable() {
  const rows = currentAreaData().squad || [];
  const tbody = document.querySelector('#squadTable tbody');
  tbody.innerHTML = rows.map((r, idx) => {
    const rate = window.KpiCalc.resolutionRate(r.bugsOpened, r.bugsResolved);
    const active = r.active !== false;
    return `
    <tr data-idx="${idx}" class="${active ? '' : 'row-inactive'}">
      <td><input type="checkbox" class="row-include-checkbox" data-table="squad" data-idx="${idx}" data-field="active" ${active ? 'checked' : ''} title="Incluir esta sprint nos cálculos" /></td>
      <td><input type="date" class="cell-input date" data-table="squad" data-idx="${idx}" data-field="startDate" value="${r.startDate || ''}" /></td>
      <td><input type="date" class="cell-input date" data-table="squad" data-idx="${idx}" data-field="endDate" value="${r.endDate || ''}" /></td>
      <td><input type="text" maxlength="40" class="cell-input sprint" data-table="squad" data-idx="${idx}" data-field="sprint" value="${escapeHtml(r.sprint || '')}" placeholder="Sprint" title="${escapeHtml(r.sprint || '')}" /></td>
      <td><input type="number" min="0" class="cell-input planned" data-table="squad" data-idx="${idx}" data-field="pointsPlanned" value="${r.pointsPlanned}" placeholder="—" /></td>
      <td><input type="number" min="0" class="cell-input resolved" data-table="squad" data-idx="${idx}" data-field="pointsDelivered" value="${r.pointsDelivered}" placeholder="—" /></td>
      <td><input type="number" min="0" class="cell-input opened" data-table="squad" data-idx="${idx}" data-field="bugsOpened" value="${r.bugsOpened ?? ''}" placeholder="—" /></td>
      <td><input type="number" min="0" class="cell-input resolved" data-table="squad" data-idx="${idx}" data-field="bugsResolved" value="${r.bugsResolved ?? ''}" placeholder="—" /></td>
      <td><input type="number" min="0" class="cell-input opened" data-table="squad" data-idx="${idx}" data-field="bugsCancelled" value="${r.bugsCancelled ?? ''}" placeholder="—" /></td>
      <td class="pct-readonly">${formatPercent(rate)}</td>
      <td><button class="row-delete" data-remove="squad" data-idx="${idx}" title="Remover sprint">✕</button></td>
    </tr>
  `;
  }).join('');
}

const NON_NUMERIC_FIELDS = ['sprint', 'startDate', 'endDate'];

function bindTableEvents() {
  document.querySelectorAll('.cell-input').forEach((input) => {
    input.addEventListener('input', (e) => {
      const { table, idx, field } = e.target.dataset;
      let value = e.target.value;

      if (!NON_NUMERIC_FIELDS.includes(field) && value !== '' && Number(value) < 0) {
        e.target.classList.add('invalid');
        showToast('Não é permitido usar números negativos.', 'error');
        value = '0';
        e.target.value = '0';
      } else {
        e.target.classList.remove('invalid');
      }

      if (table === 'squad' && (field === 'startDate' || field === 'endDate') && value !== '') {
        const rows = currentAreaData().squad;
        const candidate = { ...rows[idx], [field]: value };
        const overlaps = candidate.startDate && candidate.endDate && rows.some((r, i) => {
          if (String(i) === idx) return false;
          if (!r.startDate || !r.endDate) return false;
          return new Date(candidate.startDate) <= new Date(r.endDate) && new Date(r.startDate) <= new Date(candidate.endDate);
        });
        if (overlaps) {
          e.target.classList.add('invalid');
          showToast('Essa sprint sobrepõe as datas de outra sprint já cadastrada.', 'error');
          e.target.value = rows[idx][field] || '';
          return;
        }
        e.target.classList.remove('invalid');
      }

      currentAreaData()[table][idx][field] = value;
      if (table === 'squad' && field === 'sprint') e.target.title = value;
      scheduleAutosave();
      renderAutomationMetrics();
      renderBugsMetrics();
      renderAgilityMetrics();
      renderKpis();
      if (state.page === 'dashboard') renderCharts();

      // atualiza somente a celula de percentual da linha editada, sem redesenhar tudo (mantem o foco)
      const row = e.target.closest('tr');
      const pctCell = row.querySelector('.pct-readonly');
      if (pctCell) {
        const data = currentAreaData()[table][idx];
        if (table === 'automation') {
          pctCell.textContent = formatPercent(window.KpiCalc.automationPercentage(data.planned, data.realized));
        } else if (table === 'squad') {
          pctCell.textContent = formatPercent(window.KpiCalc.resolutionRate(data.bugsOpened, data.bugsResolved));
        }
      }
    });
  });

  document.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const { remove, idx } = e.target.dataset;
      currentAreaData()[remove].splice(Number(idx), 1);
      scheduleAutosave();
      renderAll();
    });
  });

  document.querySelectorAll('.row-include-checkbox').forEach((checkbox) => {
    checkbox.addEventListener('change', (e) => {
      const { table, idx } = e.target.dataset;
      currentAreaData()[table][idx].active = e.target.checked;
      e.target.closest('tr').classList.toggle('row-inactive', !e.target.checked);
      scheduleAutosave();
      renderAutomationMetrics();
      renderBugsMetrics();
      renderAgilityMetrics();
      renderKpis();
      if (state.page === 'dashboard') renderCharts();
    });
  });
}

// --------------------------------- ADD MONTH ----------------------------------
/** Preenche o seletor de mes com apenas os meses ainda NAO cadastrados nessa tabela */
function populateMonthPicker(selectId, rows) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const available = availableMonths(rows);
  if (!available.length) {
    select.innerHTML = '<option value="">Todos os meses cadastrados</option>';
    select.disabled = true;
    return;
  }
  select.disabled = false;
  select.innerHTML = available.map((m) => `<option value="${m}">${m}</option>`).join('');
}

/** Meses do ciclo que ainda NAO existem nessa tabela (para popular o seletor de mes) */
function availableMonths(rows) {
  const used = new Set((rows || []).map((r) => r.month));
  return MONTH_CYCLE.filter((m) => !used.has(m));
}

function addMonth(chosenMonth) {
  const areaData = currentAreaData();
  const month = chosenMonth || availableMonths(areaData.automation)[0];
  if (!month) return; // todos os 12 meses ja foram cadastrados nessa tabela
  areaData.automation.push({ month, flow: '', planned: '', realized: '', homologated: '', toAnalyze: '', active: true });
  scheduleAutosave();
  renderAll();
}

function addSquadRow() {
  currentAreaData().squad.push({ id: makeId(), startDate: '', endDate: '', sprint: '', pointsPlanned: '', pointsDelivered: '', bugsOpened: '', bugsResolved: '', bugsCancelled: '', active: true });
  scheduleAutosave();
  renderAll();
}

// -------------------------------- CSV EXPORT ----------------------------------
function exportCsv() {
  const { automation, squad } = currentAreaData();
  const lines = [];
  lines.push(`Área;${state.currentArea}`);
  lines.push('');
  lines.push('Volumetria de Testes Automatizados');
  lines.push('Mês;Qtd Fluxos;Planejados;Realizados;Automações Homologadas;Automações a Analisar;Percentual;Taxa de Homologação');
  automation.forEach((r) => {
    const pct = window.KpiCalc.automationPercentage(r.planned, r.realized);
    const homologRate = window.KpiCalc.homologationRate(r.realized, r.homologated);
    lines.push(`${r.month};${r.flow ?? ''};${r.planned};${r.realized};${r.homologated ?? ''};${r.toAnalyze ?? ''};${formatPercent(pct)};${formatPercent(homologRate)}`);
  });
  lines.push('');
  lines.push('Volumetria Squad');
  lines.push('Data Início;Data Fim;Sprint;Pontos Planejados;Pontos Entregues;Bugs Abertos;Bugs Resolvidos;Bugs Cancelados;Índice de Resolução');
  (squad || []).forEach((r) => {
    const rate = window.KpiCalc.resolutionRate(r.bugsOpened, r.bugsResolved);
    lines.push(`${r.startDate ?? ''};${r.endDate ?? ''};${r.sprint ?? ''};${r.pointsPlanned ?? ''};${r.pointsDelivered ?? ''};${r.bugsOpened ?? ''};${r.bugsResolved ?? ''};${r.bugsCancelled ?? ''};${formatPercent(rate)}`);
  });

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kpis_${state.currentArea}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ------------------------------- DUPLICAR ESTRUTURA -----------------------------
function duplicateStructureToAllAreas() {
  const source = JSON.parse(JSON.stringify(currentAreaData()));
  AREA_NAMES.forEach((name) => {
    if (name === state.currentArea) return;
    const copy = JSON.parse(JSON.stringify(source));
    // cada linha da Tabela 3 precisa de um id proprio (chave primaria global no Supabase)
    copy.squad = (copy.squad || []).map((r) => ({ ...r, id: makeId() }));
    state.data[name] = copy;
  });
  scheduleAutosave();
  showToast(`Estrutura de "${state.currentArea}" duplicada para todas as áreas.`, 'success');
  renderAll();
}

// --------------------------- INFORMATIVO (modal de abertura) ---------------------------
// Conteudo cadastrado na aba Cadastro (card "Informativo"), igual para todas as squads.
// Gravado no Supabase (tabela app_settings) ou, sem Supabase/sem migration, so neste navegador.
// O modal abre ao carregar a pagina; "Nao exibir novamente" guarda a VERSAO do conteudo vista
// neste navegador. Quando o conteudo muda, a versao muda e o modal volta a aparecer.
const INFO_LOCAL_KEY = 'kpi_informativo_v1';      // copia local do conteudo
const INFO_SEEN_KEY = 'kpi_informativo_visto';    // versao marcada como "nao exibir novamente"
let informativo = defaultInformativo();
let informativoDirty = false;
let informativoMissingTable = false;

function defaultInformativo() {
  return { enabled: true, title: 'Informativo', items: [] };
}

function normalizeInformativo(v) {
  const base = defaultInformativo();
  if (!v || typeof v !== 'object') return base;
  return {
    enabled: v.enabled !== false,
    title: typeof v.title === 'string' && v.title.trim() ? v.title : base.title,
    items: Array.isArray(v.items)
      ? v.items.map((it) => ({ id: it.id || makeId(), date: it.date || '', title: it.title || '', description: it.description || '' }))
      : [],
  };
}

function safeStorageGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeStorageSet(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* navegador sem storage */ } }

/** Itens com algum texto, em ordem de data (sem data vai para o fim) */
function informativoVisibleItems(info = informativo) {
  return info.items
    .filter((it) => (it.title || '').trim() || (it.description || '').trim())
    .slice()
    .sort((a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : 0);
}

/** Versao do conteudo exibido (muda sempre que titulo/itens mudam) */
function informativoVersion(info = informativo) {
  const str = JSON.stringify({ t: info.title, i: informativoVisibleItems(info).map((it) => [it.date, it.title, it.description]) });
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function formatInfoDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

async function loadInformativo() {
  const local = (() => { try { return JSON.parse(safeStorageGet(INFO_LOCAL_KEY) || 'null'); } catch (e) { return null; } })();
  if (window.DataStore.IS_SUPABASE_CONFIGURED && window.DataStore.fetchInformativo) {
    try {
      const res = await window.DataStore.fetchInformativo();
      if (res.missingTable) {
        informativoMissingTable = true;
        informativo = normalizeInformativo(local);
        return;
      }
      informativo = normalizeInformativo(res.value);
      return;
    } catch (err) {
      console.error('Falha ao carregar o informativo:', err);
    }
  }
  informativo = normalizeInformativo(local);
}

async function saveInformativoNow() {
  if (MODO_DIRETORIA) return;
  const value = normalizeInformativo(informativo);
  if (!MODO_DIRETORIA) safeStorageSet(INFO_LOCAL_KEY, JSON.stringify(value));
  if (window.DataStore.IS_SUPABASE_CONFIGURED && window.DataStore.saveInformativo) {
    try {
      const res = await window.DataStore.saveInformativo(value);
      if (res.missingTable) {
        informativoMissingTable = true;
        informativoDirty = false;
        renderInformativoEditor();
        showToast('Informativo salvo só neste navegador: rode a migration supabase/migration_informativo.sql no Supabase.', 'error');
        return;
      }
      informativoMissingTable = false;
    } catch (err) {
      console.error(err);
      showToast('Erro ao salvar o informativo no Supabase. Ele ficou salvo só neste navegador.', 'error');
      return;
    }
  }
  informativoDirty = false;
  renderInformativoEditor();
  showToast('Informativo salvo com sucesso!', 'success');
}

function renderInformativoEditor() {
  const box = document.getElementById('infoEditor');
  if (!box) return;
  const rows = informativo.items.map((it, idx) => `
    <tr>
      <td><input type="date" class="cell-input info-date" data-info-idx="${idx}" data-info-field="date" value="${escapeHtml(it.date)}" /></td>
      <td><input type="text" maxlength="80" class="cell-input info-item-title" data-info-idx="${idx}" data-info-field="title" value="${escapeHtml(it.title)}" placeholder="Título" /></td>
      <td><textarea rows="2" maxlength="400" class="cell-input" data-info-idx="${idx}" data-info-field="description" placeholder="Descrição (opcional)">${escapeHtml(it.description)}</textarea></td>
      <td><button class="row-delete" type="button" data-info-remove="${idx}" title="Remover item">✕</button></td>
    </tr>`).join('');

  const status = informativoDirty
    ? '<span class="info-unsaved">● Alterações não salvas — clique em "Salvar informativo"</span>'
    : (informativoMissingTable ? '<span class="info-unsaved">Salvo só neste navegador — rode a migration supabase/migration_informativo.sql</span>' : '');

  box.innerHTML = `
    <div class="info-settings">
      <label><input type="checkbox" class="row-include-checkbox" id="infoEnabled" ${informativo.enabled ? 'checked' : ''} /> Exibir o informativo ao abrir o painel</label>
      <label>Título do modal <input type="text" maxlength="60" class="cell-input" id="infoTitleInput" value="${escapeHtml(informativo.title)}" /></label>
    </div>
    <p class="info-hint">Os itens aparecem em ordem de data, como uma linha do tempo. Ao salvar uma alteração, o modal volta a aparecer até para quem marcou "Não exibir novamente". ${status}</p>
    ${informativo.items.length ? `
    <div class="table-scroll" style="padding:0;">
      <table class="data-table info-table">
        <thead><tr><th>Data</th><th>Título</th><th>Descrição</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>` : '<div class="info-empty">Nenhum item cadastrado. Clique em "+ Adicionar item".</div>'}
  `;

  const markDirty = () => {
    if (!informativoDirty) { informativoDirty = true; renderInformativoStatusOnly(); }
  };
  document.getElementById('infoEnabled').addEventListener('change', (e) => { informativo.enabled = e.target.checked; markDirty(); });
  document.getElementById('infoTitleInput').addEventListener('input', (e) => { informativo.title = e.target.value; markDirty(); });
  box.querySelectorAll('[data-info-field]').forEach((el) => {
    el.addEventListener('input', (e) => {
      const it = informativo.items[Number(e.target.dataset.infoIdx)];
      if (it) { it[e.target.dataset.infoField] = e.target.value; markDirty(); }
    });
  });
  box.querySelectorAll('[data-info-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      informativo.items.splice(Number(btn.dataset.infoRemove), 1);
      informativoDirty = true;
      renderInformativoEditor();
    });
  });
}

/** Atualiza so o aviso de "nao salvo" sem redesenhar os campos (nao perde o foco ao digitar) */
function renderInformativoStatusOnly() {
  const hint = document.querySelector('#infoEditor .info-hint');
  if (!hint || hint.querySelector('.info-unsaved')) return;
  hint.insertAdjacentHTML('beforeend', ' <span class="info-unsaved">● Alterações não salvas — clique em "Salvar informativo"</span>');
}

function openInformativoModal({ preview = false } = {}) {
  const overlay = document.getElementById('infoOverlay');
  if (!overlay) return;
  const items = informativoVisibleItems();
  document.getElementById('infoTitle').textContent = informativo.title || 'Informativo';
  document.getElementById('infoMeta').textContent = preview ? 'Pré-visualização (como ficará para quem abrir o painel)' : '';
  document.getElementById('infoBody').innerHTML = items.length
    ? `<ul class="info-timeline">${items.map((it) => `
        <li>
          ${it.date ? `<div class="info-tl-date">${escapeHtml(formatInfoDate(it.date))}</div>` : ''}
          ${it.title ? `<div class="info-tl-title">${escapeHtml(it.title)}</div>` : ''}
          ${it.description ? `<div class="info-tl-desc">${escapeHtml(it.description)}</div>` : ''}
        </li>`).join('')}</ul>`
    : '<div class="info-empty">Nenhum item cadastrado ainda.</div>';
  const dontShow = document.getElementById('infoDontShow');
  dontShow.checked = false;
  dontShow.parentElement.style.visibility = preview ? 'hidden' : '';
  overlay.dataset.preview = preview ? '1' : '';
  overlay.style.display = 'flex';
  overlay.setAttribute('aria-hidden', 'false');
}

function closeInformativoModal() {
  const overlay = document.getElementById('infoOverlay');
  if (!overlay || overlay.style.display !== 'flex') return;
  // "Nao exibir novamente": guarda a versao atual; se o conteudo mudar, o modal volta
  if (!overlay.dataset.preview && document.getElementById('infoDontShow').checked) {
    safeStorageSet(INFO_SEEN_KEY, informativoVersion());
  }
  overlay.style.display = 'none';
  overlay.setAttribute('aria-hidden', 'true');
}

/** Abre o modal ao carregar a pagina, se estiver ativo, tiver itens e nao foi marcado "nao exibir" */
function maybeShowInformativo() {
  if (!informativo.enabled || !informativoVisibleItems().length) return;
  if (safeStorageGet(INFO_SEEN_KEY) === informativoVersion()) return;
  openInformativoModal();
}

function bindInformativo() {
  document.getElementById('infoCloseX').addEventListener('click', closeInformativoModal);
  document.getElementById('infoClose').addEventListener('click', closeInformativoModal);
  document.getElementById('infoOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'infoOverlay') closeInformativoModal();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeInformativoModal(); });
  document.getElementById('infoAddBtn').addEventListener('click', () => {
    informativo.items.push({ id: makeId(), date: new Date().toISOString().slice(0, 10), title: '', description: '' });
    informativoDirty = true;
    renderInformativoEditor();
    const titles = document.querySelectorAll('#infoEditor .info-item-title');
    if (titles.length) titles[titles.length - 1].focus();
  });
  document.getElementById('infoSaveBtn').addEventListener('click', saveInformativoNow);
  document.getElementById('infoPreviewBtn').addEventListener('click', () => openInformativoModal({ preview: true }));
}

// ----------------------------------- MODE --------------------------------------
function setPage(page) {
  if (MODO_DIRETORIA && page !== 'dashboard') return; // Visao Diretoria: so o Dashboard
  state.page = page;
  if (page === 'cadastro' && state.view === 'overview') {
    state.view = 'squad'; // Cadastro e sempre de uma squad
    renderAreaTabs();
  }
  document.querySelectorAll('.page-btn').forEach((b) => {
    const active = b.dataset.page === page;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.getElementById('pageDashboard').style.display = page === 'dashboard' ? '' : 'none';
  document.getElementById('pageCadastro').style.display = page === 'cadastro' ? '' : 'none';
  if (page === 'dashboard') {
    // ao reexibir o Dashboard, graficos, cards e textareas dos KPIs precisam ser
    // recalculados: com display:none, scrollHeight = 0 e o texto aparece cortado.
    renderAutomationMetrics();
    renderBugsMetrics();
    renderAgilityMetrics();
    renderVerdict();
    applyView();
  }
}

function bindPageToggle() {
  document.querySelectorAll('.page-btn').forEach((btn) => {
    btn.addEventListener('click', () => setPage(btn.dataset.page));
  });
}

// ---------------------------------- RENDER ALL ----------------------------------
function renderAll() {
  renderAutomationMetrics();
  renderBugsMetrics();
  renderAgilityMetrics();
  renderVerdict();
  renderTargetsCard();
  if (state.page === 'dashboard' && state.view !== 'overview') renderCharts();
  if (state.view === 'overview') renderOverview();
  renderKpis();
  renderAutomationTable();
  renderSquadTable();
  bindTableEvents();
}

// ============================================================================
// RESUMO EXECUTIVO
// ============================================================================

function summaryItemHtml(item, kind) {
  const icon = kind === 'positive' ? '✅' : '⚠️';
  return `
    <div class="summary-item">
      <span class="summary-item-icon">${icon}</span>
      <span class="summary-item-text">${escapeHtml(item.text)}</span>
    </div>
  `;
}

function actionItemHtml(text) {
  return `
    <div class="summary-item">
      <span class="summary-item-icon">➡️</span>
      <span class="summary-item-text">${escapeHtml(text)}</span>
    </div>
  `;
}

function renderExecutiveSummaryContent(summary) {
  const body = document.getElementById('execSummaryBody');
  const meta = document.getElementById('execSummaryMeta');

  if (summary.insufficientData) {
    meta.textContent = '';
    body.innerHTML = '<p class="summary-empty">Não há dados suficientes para gerar o Resumo Executivo.</p>';
    return;
  }

  const now = new Date();
  const updatedAt = now.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const dataUpdated = formatDateTime(currentAreaData().lastUpdated);
  meta.textContent = `${state.currentArea} · ${summary.periodLabel} · ${dataUpdated ? `Dados atualizados em ${dataUpdated} · ` : ''}Gerado em ${updatedAt}`;

  const noPrevHtml = summary.noPreviousPeriod
    ? '<p class="summary-empty">Sem período anterior para comparação.</p>'
    : '';

  const actionsHtml = summary.actions.length
    ? summary.actions.map((a) => actionItemHtml(a)).join('')
    : '<div class="summary-empty">Nenhuma ação necessária no momento.</div>';

  const sectionsHtml = (summary.sections || []).map((sec) => summarySectionHtml(sec)).join('');

  body.innerHTML = `
    <div class="summary-overall">${escapeHtml(summary.overallSentence)}</div>
    ${noPrevHtml}
    <div class="summary-segments">${sectionsHtml}</div>
    <div class="summary-section summary-actions">
      <div class="summary-section-title">Ações Recomendadas</div>
      ${actionsHtml}
    </div>
  `;
}

function trendChipHtml(trend) {
  if (!trend) return '';
  const cls = trend.dir === 'none' ? 'none' : trend.good === true ? 'good' : trend.good === false ? 'bad' : 'flat';
  const symbol = trend.dir === 'up' ? '▲' : trend.dir === 'down' ? '▼' : trend.dir === 'flat' ? '■' : '•';
  return `<div class="summary-trend ${cls}"><span class="summary-trend-symbol">${symbol}</span>${escapeHtml(trend.text)}</div>`;
}

function summarySectionHtml(sec) {
  const rows = sec.metrics.length
    ? sec.metrics.map((m) => `
        <div class="summary-metric">
          <div class="summary-metric-main">
            <span class="summary-metric-label">${escapeHtml(m.label)}</span>
            <span class="summary-metric-value">${escapeHtml(m.value)}</span>
          </div>
          ${m.detail ? `<div class="summary-metric-detail">${escapeHtml(m.detail)}</div>` : ''}
          ${trendChipHtml(m.trend)}
        </div>`).join('')
    : '<div class="summary-empty">Sem dados cadastrados.</div>';
  return `
    <div class="summary-segment seg-${sec.key}">
      <div class="summary-segment-head">
        <span class="summary-segment-icon">${sec.icon}</span>
        <div>
          <div class="summary-segment-title">${escapeHtml(sec.title)}</div>
          <div class="summary-segment-period">${escapeHtml(sec.period)}</div>
        </div>
      </div>
      <div class="summary-segment-body">${rows}</div>
      <div class="summary-segment-conclusion">${escapeHtml(sec.conclusion)}</div>
    </div>
  `;
}

function executiveSummaryToPlainText(summary) {
  if (summary.insufficientData) return 'Não há dados suficientes para gerar o Resumo Executivo.';
  const lines = [];
  lines.push('RESUMO EXECUTIVO');
  lines.push(summary.periodLabel);
  lines.push('');
  lines.push(summary.overallSentence);
  if (summary.noPreviousPeriod) lines.push('(Sem período anterior para comparação.)');
  lines.push('');
  (summary.sections || []).forEach((sec) => {
    lines.push(`${sec.title.toUpperCase()} — ${sec.period}`);
    sec.metrics.forEach((m) => {
      lines.push(`- ${m.label}: ${m.value}${m.detail ? ` (${m.detail})` : ''}`);
      if (m.trend) lines.push(`    ${m.trend.text}`);
    });
    lines.push(`  > ${sec.conclusion}`);
    lines.push('');
  });
  lines.push('AÇÕES RECOMENDADAS');
  (summary.actions.length ? summary.actions.map((a) => `- ${a}`) : ['- Nenhuma ação necessária.']).forEach((l) => lines.push(l));
  return lines.join('\n');
}

let lastExecutiveSummary = null;

function openExecutiveSummary() {
  const { automation, squad } = currentAreaData();
  const { startId, endId } = currentSprintFilter();
  // A secao de Agilidade respeita o Filtro de Sprints, se estiver aplicado
  lastExecutiveSummary = window.KpiCalc.buildExecutiveSummary(automation, squad, { sprintStartId: startId, sprintEndId: endId });
  renderExecutiveSummaryContent(lastExecutiveSummary);

  const overlay = document.getElementById('execSummaryOverlay');
  overlay.style.display = 'flex';
  overlay.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeExecutiveSummary() {
  const overlay = document.getElementById('execSummaryOverlay');
  overlay.style.display = 'none';
  overlay.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function bindExecutiveSummary() {
  const btn = document.getElementById('execSummaryBtn');
  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.classList.add('loading');
    // pequeno atraso proposital so para dar feedback visual de carregamento
    setTimeout(() => {
      openExecutiveSummary();
      btn.disabled = false;
      btn.classList.remove('loading');
    }, 250);
  });

  document.getElementById('execSummaryCloseX').addEventListener('click', closeExecutiveSummary);
  document.getElementById('execSummaryClose').addEventListener('click', closeExecutiveSummary);
  document.getElementById('execSummaryOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'execSummaryOverlay') closeExecutiveSummary();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('execSummaryOverlay').style.display === 'flex') {
      closeExecutiveSummary();
    }
  });

  document.getElementById('execSummaryCopy').addEventListener('click', async () => {
    if (!lastExecutiveSummary) return;
    const text = executiveSummaryToPlainText(lastExecutiveSummary);
    try {
      await navigator.clipboard.writeText(text);
      showToast('Resumo copiado para a área de transferência!', 'success');
    } catch (err) {
      console.error(err);
      showToast('Não foi possível copiar automaticamente. Selecione o texto manualmente.', 'error');
    }
  });

  document.getElementById('execSummaryPrint').addEventListener('click', () => {
    window.print();
  });
}

// ------------------------------------ INIT ---------------------------------------
async function init() {
  renderAreaTabs();
  await loadInitialData();
  renderAreaTabs();

  // Visao Diretoria: sempre abre no Dashboard, comecando pela Visao Geral (todas as squads)
  if (MODO_DIRETORIA) {
    document.body.classList.add('modo-diretoria');
    document.title = 'KPIs Área de Qualidade · Visão Diretoria';
    const brandTitle = document.querySelector('.brand-text h1');
    if (brandTitle) brandTitle.insertAdjacentHTML('beforeend', ' <span class="diretoria-badge">Visão Diretoria</span>');
    state.page = 'dashboard';
    state.view = 'overview';
    kpiEditMode = false;
  }

  // aplica a tela inicial (Dashboard ou Cadastro) de acordo com o estado carregado
  if (state.view !== 'overview' && state.view !== 'squad') state.view = 'squad';
  if (state.page === 'cadastro' && state.view === 'overview') state.view = 'squad';
  document.querySelectorAll('.page-btn').forEach((b) => {
    const active = b.dataset.page === state.page;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.getElementById('pageDashboard').style.display = state.page === 'dashboard' ? '' : 'none';
  document.getElementById('pageCadastro').style.display = state.page === 'cadastro' ? '' : 'none';
  renderAreaTabs();
  applyView();

  renderAll();

  document.getElementById('saveBtn').addEventListener('click', persistState);
  document.getElementById('editKpisBtn').addEventListener('click', () => {
    const btn = document.getElementById('editKpisBtn');
    if (!kpiEditMode) {
      // entra em modo de edicao: destrava os campos de titulo/descricao
      kpiEditMode = true;
      btn.textContent = '💾 Salvar KPIs';
      renderKpis();
    } else {
      // salva e trava os campos de novo
      kpiEditMode = false;
      btn.textContent = '✎ Editar KPIs';
      renderKpis();
      persistState();
    }
  });
  document.getElementById('duplicateBtn').addEventListener('click', duplicateStructureToAllAreas);
  document.getElementById('applyTargetsAllBtn').addEventListener('click', applyTargetsToAllAreas);
  document.getElementById('exportCsvBtn').addEventListener('click', exportCsv);
  document.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.add === 'squad') {
        addSquadRow();
        return;
      }
      const picker = document.getElementById('automationMonthPicker');
      const chosenMonth = picker && picker.value ? picker.value : null;
      addMonth(chosenMonth);
    });
  });
  bindPageToggle();
  bindExecutiveSummary();

  // Informativo: carrega o conteudo, monta o editor do Cadastro e abre o modal ao carregar a pagina
  bindInformativo();
  await loadInformativo();
  renderInformativoEditor();
  maybeShowInformativo();

  document.querySelectorAll('[data-collapse]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = document.getElementById(btn.dataset.collapse);
      if (card) card.classList.toggle('collapsed');
    });
  });

  // rede de seguranca final: garante que a ultima versao fique no navegador
  // mesmo se a aba for fechada antes do autosave (1.5s) disparar.
  window.addEventListener('beforeunload', () => {
    if (MODO_DIRETORIA) return; // somente leitura: nao grava nada no navegador
    window.DataStore.localSave(state);
  });

  // se o usuario trocar de aba/minimizar antes do debounce do autosave (900ms)
  // terminar, tenta sincronizar agora mesmo em vez de esperar
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.__dirty) {
      clearTimeout(autosaveTimer);
      persistState({ silent: true });
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
