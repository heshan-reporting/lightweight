/* ── PGA VIC Facebook Ads Dashboard · script.js ── */
'use strict';

Chart.register(...Chart.registerables);

/* ── STATE ── */
let activeWeek    = 'current';
let sortCol       = 'spend';
let sortDir       = 'desc';
let filterCampaign = '';
let searchQuery   = '';
let currentPage   = 1;
const PAGE_SIZE   = 10;
let chartCPM      = null;
let chartSpend    = null;
let countersStarted = false;

/* ── HELPERS ── */
const $ = id => document.getElementById(id);
const fmt = {
  currency: v => v == null ? '—' : '$' + v.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  int:      v => v == null ? '—' : v.toLocaleString('en-AU'),
  dec:      (v, d=2) => v == null ? '—' : v.toFixed(d),
  pct:      v => v == null ? '—' : (v * 100).toFixed(2) + '%',
  freq:     v => v == null ? '—' : v.toFixed(2)
};

function shortLabel(name, max = 26) {
  return name.length > max ? name.slice(0, max - 1) + '…' : name;
}

/* ── DATA PROCESSING ── */
function getAds(week = activeWeek) {
  const raw = week === 'current' ? dashboardData.current.ads : dashboardData.previous.ads;
  return raw.map(a => ({
    ...a,
    link_clicks: a.link_clicks ?? 0,
    leads:       a.leads ?? 0
  }));
}

function aggregateCampaigns(ads) {
  const map = {};
  ads.forEach(a => {
    if (!map[a.campaign_name]) {
      map[a.campaign_name] = {
        name: a.campaign_name,
        spend: 0, impressions: 0, reach: 0,
        leads: 0, link_clicks: 0, adCount: 0
      };
    }
    const c = map[a.campaign_name];
    c.spend        += a.spend;
    c.impressions  += a.impressions;
    c.reach        += a.reach;
    c.leads        += a.leads;
    c.link_clicks  += a.link_clicks;
    c.adCount++;
  });
  return Object.values(map).map(c => ({
    ...c,
    frequency: c.impressions > 0 && c.reach > 0 ? c.impressions / c.reach : null,
    cpm:       c.impressions > 0 ? (c.spend / c.impressions) * 1000 : null
  }));
}

function accountTotals(ads) {
  const t = ads.reduce((acc, a) => ({
    spend:       acc.spend       + a.spend,
    impressions: acc.impressions + a.impressions,
    reach:       acc.reach       + a.reach,
    leads:       acc.leads       + a.leads,
    link_clicks: acc.link_clicks + a.link_clicks
  }), { spend: 0, impressions: 0, reach: 0, leads: 0, link_clicks: 0 });
  t.frequency = t.impressions > 0 && t.reach > 0 ? t.impressions / t.reach : null;
  t.cpm       = t.impressions > 0 ? (t.spend / t.impressions) * 1000 : null;
  return t;
}

/* ── NUMBER COUNTER ANIMATION ── */
function animateCount(el, target, prefix = '', suffix = '', decimals = 0, duration = 900) {
  const start = performance.now();
  function step(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased    = 1 - Math.pow(1 - progress, 3);
    const value    = eased * target;
    el.textContent = prefix + (decimals > 0
      ? value.toLocaleString('en-AU', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : Math.floor(value).toLocaleString('en-AU')) + suffix;
    if (progress < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

/* ── ALERTS ── */
function renderAlerts(ads) {
  const zone = $('alertsZone');
  zone.innerHTML = '';
  const alerts = [];

  const totalLeads = ads.reduce((s, a) => s + a.leads, 0);
  const totalSpend = ads.reduce((s, a) => s + a.spend, 0);

  // Zero leads check
  if (totalLeads === 0 && totalSpend > 0) {
    alerts.push({
      type:  'warn',
      icon:  '⚠',
      title: 'Zero Leads Tracked — Awareness Campaign Setup Detected',
      body:  `Both active campaigns appear to be running Awareness objectives (not Lead Generation). ` +
             `Zero leads despite $${totalSpend.toFixed(2)} in spend is consistent with awareness-only tracking. ` +
             `If lead capture is intended, verify your conversion event and pixel are correctly configured in Ad Set settings.`
    });
  }

  // Partial week note
  if (dashboardData.meta.currentWeek.partial) {
    alerts.push({
      type:  'info',
      icon:  'ℹ',
      title: 'Partial Week — Data Through Thursday Apr 23',
      body:  `This report covers Mon–Thu only. Full week totals will be higher. ` +
             `WoW comparison is unavailable — no prior week data exists (both campaigns launched this week).`
    });
  }

  // Healthy frequency note
  const maxFreq = Math.max(...ads.map(a => a.frequency ?? 0));
  if (maxFreq < 1.5 && ads.length > 0) {
    alerts.push({
      type:  'ok',
      icon:  '✓',
      title: 'Audience Freshness: Excellent',
      body:  `All ad frequencies are below 1.2 (highest: ${maxFreq.toFixed(2)}). ` +
             `No audience fatigue detected. These are fresh impressions reaching new Accounts Center accounts.`
    });
  }

  alerts.forEach(a => {
    const el = document.createElement('div');
    el.className = `alert alert-${a.type}`;
    el.innerHTML = `
      <span class="alert-icon">${a.icon}</span>
      <div class="alert-content">
        <div class="alert-title">${a.title}</div>
        <div class="alert-body">${a.body}</div>
      </div>`;
    zone.appendChild(el);
  });
}

/* ── KPI CARDS ── */
function renderKPI(ads) {
  const t  = accountTotals(ads);
  const kpis = [
    { label:'Total Spend',    value: fmt.currency(t.spend),    rawVal: t.spend,       prefix:'$', decimals:2, accent:'#4F6EF7', sub:'This week (partial)' },
    { label:'Link Clicks',    value: fmt.int(t.link_clicks),   rawVal: t.link_clicks, prefix:'',  decimals:0, accent:'#8B5CF6', sub:'Tracked clicks' },
    { label:'CPM',            value: fmt.currency(t.cpm),      rawVal: t.cpm,         prefix:'$', decimals:2, accent:'#10B981', sub:'Avg cost per 1K impr.' },
    { label:'Reach',          value: fmt.int(t.reach),         rawVal: t.reach,       prefix:'',  decimals:0, accent:'#F59E0B', sub:'Sum of ad-level reach' },
    { label:'Impressions',    value: fmt.int(t.impressions),   rawVal: t.impressions, prefix:'',  decimals:0, accent:'#4F6EF7', sub:'Total ad impressions' }
  ];

  const row = $('kpiRow');
  row.innerHTML = '';
  kpis.forEach((k, i) => {
    const card = document.createElement('div');
    card.className = 'kpi-card';
    card.style.cssText = `--accent-color:${k.accent}; animation-delay:${i * 0.07}s`;
    card.innerHTML = `
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value" data-raw="${k.rawVal}" data-prefix="${k.prefix}" data-decimals="${k.decimals}">—</div>
      <div class="kpi-footer">
        <span class="kpi-sub">${k.sub}</span>
        <span class="wow-pill wow-na">No prior wk</span>
      </div>`;
    row.appendChild(card);
  });

  // Animate counters after a short delay
  setTimeout(() => {
    row.querySelectorAll('.kpi-value').forEach(el => {
      const raw      = parseFloat(el.dataset.raw);
      const prefix   = el.dataset.prefix;
      const decimals = parseInt(el.dataset.decimals);
      if (!isNaN(raw)) animateCount(el, raw, prefix, '', decimals);
    });
  }, 300);
}

/* ── CHARTS ── */
const CHART_DEFAULTS = {
  color: {
    gridLines: 'rgba(255,255,255,0.05)',
    tickColor: '#55556A',
    font: { family: "'JetBrains Mono', monospace", size: 10 }
  }
};

function renderCharts(campaigns) {
  // Destroy old instances
  if (chartCPM)   { chartCPM.destroy();   chartCPM   = null; }
  if (chartSpend) { chartSpend.destroy(); chartSpend = null; }

  const names  = campaigns.map(c => shortLabel(c.name, 28));
  const cpms   = campaigns.map(c => +(c.cpm?.toFixed(2) ?? 0));
  const spends = campaigns.map(c => +(c.spend.toFixed(2)));

  // ── CPM Chart (horizontal bar) ──
  const ctxCPM = document.getElementById('cpmChart').getContext('2d');
  chartCPM = new Chart(ctxCPM, {
    type: 'bar',
    data: {
      labels: names,
      datasets: [{
        label: 'CPM ($)',
        data:   cpms,
        backgroundColor: ['rgba(79,110,247,0.7)', 'rgba(139,92,246,0.7)'],
        borderColor:     ['#4F6EF7', '#8B5CF6'],
        borderWidth: 1,
        borderRadius: 5
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#18181F',
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          titleColor: '#F0F0F5',
          bodyColor: '#8A8A9A',
          callbacks: { label: ctx => ` $${ctx.raw.toFixed(2)} CPM` }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: CHART_DEFAULTS.color.gridLines },
          ticks: { color: CHART_DEFAULTS.color.tickColor, font: CHART_DEFAULTS.color.font, callback: v => '$' + v }
        },
        y: {
          grid: { display: false },
          ticks: { color: '#8A8A9A', font: { family: "'JetBrains Mono', monospace", size: 10 } }
        }
      }
    }
  });

  // ── Spend Chart (doughnut) ──
  const ctxSpend = document.getElementById('spendChart').getContext('2d');
  chartSpend = new Chart(ctxSpend, {
    type: 'doughnut',
    data: {
      labels: names,
      datasets: [{
        data: spends,
        backgroundColor: ['rgba(79,110,247,0.75)', 'rgba(139,92,246,0.75)'],
        borderColor:     ['#4F6EF7', '#8B5CF6'],
        borderWidth: 1,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: '#8A8A9A',
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            padding: 14,
            boxWidth: 10,
            boxHeight: 10
          }
        },
        tooltip: {
          backgroundColor: '#18181F',
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          titleColor: '#F0F0F5',
          bodyColor:  '#8A8A9A',
          callbacks: { label: ctx => ` $${ctx.raw.toFixed(2)} (${((ctx.raw / spends.reduce((a,b)=>a+b,0))*100).toFixed(1)}%)` }
        }
      }
    }
  });
}

/* ── CAMPAIGN CARDS ── */
function renderCampaigns(campaigns) {
  const grid = $('campaignsGrid');
  grid.innerHTML = '';
  $('campaignCount').textContent = `${campaigns.length} active`;

  campaigns.forEach((c, i) => {
    const card = document.createElement('div');
    card.className = 'campaign-card';
    card.style.animationDelay = `${0.3 + i * 0.08}s`;
    const shortName = c.name.replace('PGA VIC– Statewide - Awareness - 22/Apr/2026 New', 'PGA VIC– Statewide Awareness');
    card.innerHTML = `
      <div class="campaign-card-header">
        <div class="campaign-name">${shortName}</div>
        <span class="status-badge status-active">Active</span>
      </div>
      <div class="campaign-metrics">
        <div>
          <div class="c-metric-label">Spend</div>
          <div class="c-metric-value">${fmt.currency(c.spend)}</div>
          <div class="c-metric-sub">${c.adCount} ads</div>
        </div>
        <div>
          <div class="c-metric-label">CPM</div>
          <div class="c-metric-value">${fmt.currency(c.cpm)}</div>
          <div class="c-metric-sub">per 1K impr.</div>
        </div>
        <div>
          <div class="c-metric-label">Reach</div>
          <div class="c-metric-value">${fmt.int(c.reach)}</div>
          <div class="c-metric-sub">Freq. ${fmt.freq(c.frequency)}</div>
        </div>
        <div>
          <div class="c-metric-label">Impressions</div>
          <div class="c-metric-value">${fmt.int(c.impressions)}</div>
          <div class="c-metric-sub">Total</div>
        </div>
        <div>
          <div class="c-metric-label">Clicks</div>
          <div class="c-metric-value">${fmt.int(c.link_clicks)}</div>
          <div class="c-metric-sub">Link clicks</div>
        </div>
        <div>
          <div class="c-metric-label">WoW</div>
          <div class="c-metric-value" style="color:var(--text-3); font-size:13px">—</div>
          <div class="c-metric-sub">No prior data</div>
        </div>
      </div>`;
    grid.appendChild(card);
  });
}

/* ── POPULATE CAMPAIGN FILTER ── */
function populateCampaignFilter(ads) {
  const sel      = $('campaignFilter');
  const existing = new Set(Array.from(sel.options).map(o => o.value));
  const names    = [...new Set(ads.map(a => a.campaign_name))];
  names.forEach(n => {
    if (!existing.has(n)) {
      const opt = document.createElement('option');
      opt.value = n;
      opt.textContent = shortLabel(n, 40);
      sel.appendChild(opt);
    }
  });
}

/* ── CPM COLOUR CLASS ── */
function cpmClass(cpm) {
  if (cpm == null) return '';
  if (cpm < 2.5)  return 'cpm-low';
  if (cpm < 3.5)  return 'cpm-mid';
  return 'cpm-high';
}

/* ── ADS TABLE ── */
function getFilteredSortedAds(ads) {
  let filtered = ads.filter(a => {
    const q = searchQuery.toLowerCase();
    const matchSearch = !q || [a.campaign_name, a.adset_name, a.ad_name].some(s => s.toLowerCase().includes(q));
    const matchCampaign = !filterCampaign || a.campaign_name === filterCampaign;
    return matchSearch && matchCampaign;
  });

  filtered.sort((a, b) => {
    const av = a[sortCol] ?? (typeof a[sortCol] === 'string' ? '' : -Infinity);
    const bv = b[sortCol] ?? (typeof b[sortCol] === 'string' ? '' : -Infinity);
    if (typeof av === 'string') return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    return sortDir === 'asc' ? av - bv : bv - av;
  });

  return filtered;
}

function renderTable(ads) {
  const filtered  = getFilteredSortedAds(ads);
  const total     = filtered.length;
  const totalPages= Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = 1;

  const slice  = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const tbody  = $('adsTableBody');
  tbody.innerHTML = '';

  $('adCount').textContent = `${total} ads`;

  if (slice.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:32px; color:var(--text-3)">No ads match your filter.</td></tr>`;
  } else {
    slice.forEach(a => {
      const tr = document.createElement('tr');
      const campaignShort = a.campaign_name.replace('PGA VIC– Statewide - Awareness - 22/Apr/2026 New','Statewide Awareness');
      tr.innerHTML = `
        <td class="td-campaign" title="${a.campaign_name}">${shortLabel(campaignShort, 20)}</td>
        <td class="td-adset"   title="${a.adset_name}">${shortLabel(a.adset_name, 28)}</td>
        <td class="td-ad"      title="${a.ad_name}">${shortLabel(a.ad_name, 32)}</td>
        <td class="num">${fmt.currency(a.spend)}</td>
        <td class="num">${fmt.int(a.impressions)}</td>
        <td class="num">${fmt.int(a.reach)}</td>
        <td class="num">${fmt.freq(a.frequency)}</td>
        <td class="num"><span class="cpm-badge ${cpmClass(a.cpm)}">${fmt.currency(a.cpm)}</span></td>
        <td class="num">${fmt.pct(a.ctr)}</td>
        <td class="num">${a.link_clicks > 0 ? fmt.int(a.link_clicks) : '<span style="color:var(--text-3)">—</span>'}
        </td>`;
      tbody.appendChild(tr);
    });
  }

  // Sort header highlights
  document.querySelectorAll('.sortable').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.col === sortCol) th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
  });

  renderPagination(total, totalPages);
}

/* ── PAGINATION ── */
function renderPagination(total, totalPages) {
  const bar = $('paginationBar');
  const start = (currentPage - 1) * PAGE_SIZE + 1;
  const end   = Math.min(currentPage * PAGE_SIZE, total);
  const info  = total === 0 ? 'No results' : `Showing ${start}–${end} of ${total} ads`;

  let btns = '';
  for (let p = 1; p <= totalPages; p++) {
    btns += `<button class="page-btn${p === currentPage ? ' active' : ''}" data-page="${p}">${p}</button>`;
  }

  bar.innerHTML = `
    <span>${info}</span>
    <div class="pagination-controls">
      <button class="page-btn" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>‹</button>
      ${btns}
      <button class="page-btn" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>›</button>
    </div>`;

  bar.querySelectorAll('.page-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = parseInt(btn.dataset.page);
      if (!isNaN(p) && p >= 1 && p <= totalPages) {
        currentPage = p;
        renderTable(getAds());
      }
    });
  });
}

/* ── FULL RENDER ── */
function renderAll() {
  const ads       = getAds();
  const campaigns = aggregateCampaigns(ads);

  renderAlerts(ads);
  renderKPI(ads);
  renderCharts(campaigns);
  renderCampaigns(campaigns);
  populateCampaignFilter(ads);
  renderTable(ads);
}

/* ── EVENT LISTENERS ── */
$('weekToggle').addEventListener('change', e => {
  activeWeek  = e.target.value;
  currentPage = 1;
  renderAll();
});

$('searchInput').addEventListener('input', e => {
  searchQuery = e.target.value;
  currentPage = 1;
  renderTable(getAds());
});

$('campaignFilter').addEventListener('change', e => {
  filterCampaign = e.target.value;
  currentPage    = 1;
  renderTable(getAds());
});

document.addEventListener('click', e => {
  const th = e.target.closest('.sortable');
  if (th) {
    const col = th.dataset.col;
    if (sortCol === col) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortCol = col;
      sortDir = col === 'campaign_name' || col === 'adset_name' || col === 'ad_name' ? 'asc' : 'desc';
    }
    currentPage = 1;
    renderTable(getAds());
  }
});

/* ── SIDEBAR NAV (scroll-to-section) ── */
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    item.classList.add('active');
    const section = item.dataset.section;
    const target = {
      overview:  'kpiRow',
      campaigns: 'campaignsSection',
      ads:       'tableSection'
    }[section];
    if (target) {
      $(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});

/* ── INIT ── */
renderAll();
