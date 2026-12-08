dash.loader('rev_monthly', { description: 'Reads the BigQuery answer (schema and rows) into rows.', fn: ({ answer, read }) => read.bigquery(answer) });
dash.loader('rev_weekly', { description: 'Reads the BigQuery answer (schema and rows) into rows.', fn: ({ answer, read }) => read.bigquery(answer) });

dash.calc('quarterly', {
  title: 'Revenue by quarter, like-for-like year over year',
  description: 'Revenue per calendar quarter for the selected metric and country. Year-over-year growth compares the same months of the previous year (so a quarter still in progress is compared with the same months a year earlier). Growth is left empty when the previous year has no data for those months.',
  inputs: ['rev_monthly'],
  fn: (rev_monthly) => {
    const p = dash.params();
    const field = (p.metric || 'net') === 'gross' ? 'gross_revenue_eur' : 'net_revenue_eur';
    const country = p.country || 'All';
    const byMonth = {};
    rev_monthly.forEach((r) => {
      if (country !== 'All' && r.country !== country) return;
      byMonth[r.month] = (byMonth[r.month] || 0) + Number(r[field] || 0);
    });
    const quarters = {};
    Object.keys(byMonth).forEach((m) => {
      const [y, mo] = m.split('-').map(Number);
      const q = Math.floor((mo - 1) / 3) + 1;
      const k = y + '-Q' + q;
      const g = quarters[k] || (quarters[k] = { year: y, q, months: [] });
      g.months.push(mo);
    });
    const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return Object.values(quarters).sort((a, b) => a.year - b.year || a.q - b.q).map((g) => {
      const months = g.months.sort((a, b) => a - b);
      const value = months.reduce((s, mo) => s + byMonth[g.year + '-' + pad(mo)], 0);
      const prevOk = months.every((mo) => byMonth[(g.year - 1) + '-' + pad(mo)] != null);
      const prev = prevOk ? months.reduce((s, mo) => s + byMonth[(g.year - 1) + '-' + pad(mo)], 0) : null;
      return {
        period: 'Q' + g.q + ' ' + g.year, year: String(g.year), quarter: 'Q' + g.q,
        months_covered: months.length, partial: months.length < 3,
        months_label: NAMES[months[0] - 1] + (months.length > 1 ? '–' + NAMES[months[months.length - 1] - 1] : ''),
        revenue_eur: Math.round(value),
        same_months_last_year_eur: prev == null ? null : Math.round(prev),
        yoy_growth_pct: prev ? Math.round(1000 * (value / prev - 1)) / 10 : null,
      };
    });
  },
});

dash.calc('yoy_table', {
  title: 'Same quarter across years',
  description: 'One row per calendar quarter: revenue of each year and like-for-like growth versus the year before (taken from the quarterly calculation).',
  inputs: ['quarterly'],
  fn: (quarterly) => ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => {
    const get = (y) => quarterly.find((r) => r.quarter === q && r.year === y) || {};
    return {
      quarter: q,
      revenue_2024_eur: get('2024').revenue_eur ?? null,
      revenue_2025_eur: get('2025').revenue_eur ?? null,
      revenue_2026_eur: get('2026').revenue_eur ?? null,
      growth_2025_pct: get('2025').yoy_growth_pct ?? null,
      growth_2026_pct: get('2026').yoy_growth_pct ?? null,
      note_2026: get('2026').partial ? get('2026').months_label + ' only' : '',
    };
  }),
});

dash.calc('key_periods', {
  title: 'Key retail periods versus a normal week',
  description: 'For each key period and year: average weekly revenue over the weeks that overlap the period, compared with the median week of the 8 weeks just before it (uplift). French-only periods use French data, US-only periods use US data; the others follow the country filter.',
  inputs: ['rev_weekly'],
  fn: (rev_weekly) => {
    const p = dash.params();
    const field = (p.metric || 'net') === 'gross' ? 'gross_revenue_eur' : 'net_revenue_eur';
    const country = p.country || 'All';
    const day = 864e5;
    const utc = (s) => { const d = s.split('-').map(Number); return Date.UTC(d[0], d[1] - 1, d[2]); };
    const iso = (t) => new Date(t).toISOString().slice(0, 10);
    const series = (scope) => {
      const by = {};
      rev_weekly.forEach((r) => {
        if (scope === 'FR' && r.country !== 'FR') return;
        if (scope === 'US' && r.country !== 'US') return;
        if (scope === 'All' && country !== 'All' && r.country !== country) return;
        by[r.week] = (by[r.week] || 0) + Number(r[field] || 0);
      });
      return Object.keys(by).sort().map((w) => ({ week: w, t: utc(w), v: by[w] }));
    };
    const defs = (y) => {
      const nov1 = Date.UTC(y, 10, 1);
      const firstThu = nov1 + ((4 - new Date(nov1).getUTCDay() + 7) % 7) * day;
      const thanksgiving = firstThu + 21 * day;
      return [
        { key: 'fr_winter_sales', label: 'French winter sales', scope: 'FR', start: Date.UTC(y, 0, 8), end: Date.UTC(y, 1, 4) },
        { key: 'fr_summer_sales', label: 'French summer sales', scope: 'FR', start: Date.UTC(y, 5, 25), end: Date.UTC(y, 6, 22) },
        { key: 'prime_day', label: 'Prime Day (US)', scope: 'US', start: Date.UTC(y, 6, 8), end: Date.UTC(y, 6, 11) },
        { key: 'august_slowdown', label: 'August slowdown (France)', scope: 'FR', start: Date.UTC(y, 7, 1), end: Date.UTC(y, 7, 20) },
        { key: 'back_to_school', label: 'Back to school (US)', scope: 'US', start: Date.UTC(y, 7, 5), end: Date.UTC(y, 7, 25) },
        { key: 'black_friday', label: 'Black Friday & Cyber Week', scope: 'All', start: thanksgiving - 3 * day, end: thanksgiving + 4 * day },
        { key: 'christmas', label: 'Christmas shopping', scope: 'All', start: Date.UTC(y, 11, 1), end: Date.UTC(y, 11, 21) },
        { key: 'year_end_lull', label: 'Christmas to New Year lull', scope: 'All', start: Date.UTC(y, 11, 24), end: Date.UTC(y, 11, 31) },
      ];
    };
    const median = (a) => { const s = a.slice().sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
    const cache = {};
    const out = [];
    [2024, 2025, 2026].forEach((y) => {
      defs(y).forEach((d) => {
        if (country === 'FR' && d.scope === 'US') return;
        if (country === 'US' && d.scope === 'FR') return;
        const s = cache[d.scope] || (cache[d.scope] = series(d.scope));
        const len = Math.round((d.end - d.start) / day) + 1;
        const need = Math.min(3, len);
        const idx = [];
        s.forEach((w, i) => {
          const a = Math.max(w.t, d.start), b = Math.min(w.t + 6 * day, d.end);
          const overlap = Math.round((b - a) / day) + 1;
          if (overlap >= need) idx.push(i);
        });
        if (!idx.length) return;
        const before = s.slice(Math.max(0, idx[0] - 8), idx[0]).map((w) => w.v);
        if (before.length < 4) return;
        const avg = idx.reduce((sum, i) => sum + s[i].v, 0) / idx.length;
        const base = median(before);
        out.push({
          key: d.key, period: d.label, year: String(y), scope: d.scope,
          start: iso(d.start), end: iso(d.end), first_week: s[idx[0]].week, last_week: s[idx[idx.length - 1]].week,
          weeks: idx.length, avg_weekly_revenue_eur: Math.round(avg), normal_week_eur: Math.round(base),
          uplift_pct: Math.round(1000 * (avg / base - 1)) / 10,
        });
      });
    });
    return out;
  },
});

dash.calc('kpis', {
  title: 'Headline figures',
  description: 'Latest complete quarter and its growth, current quarter to date versus the same months last year, last 12 months versus the 12 months before, and the latest Black Friday & Cyber Week uplift.',
  inputs: ['quarterly', 'rev_monthly', 'key_periods'],
  fn: (quarterly, rev_monthly, key_periods) => {
    const p = dash.params();
    const field = (p.metric || 'net') === 'gross' ? 'gross_revenue_eur' : 'net_revenue_eur';
    const country = p.country || 'All';
    const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const rows = [];
    const full = quarterly.filter((r) => !r.partial);
    const last = full[full.length - 1];
    if (last) rows.push({ kpi: 'last_quarter', label: last.period, value: last.revenue_eur, growth_pct: last.yoy_growth_pct });
    const cur = quarterly[quarterly.length - 1];
    if (cur && cur.partial) rows.push({ kpi: 'quarter_to_date', label: cur.period + ' to date (' + cur.months_label + ')', value: cur.revenue_eur, growth_pct: cur.yoy_growth_pct });
    const byMonth = {};
    rev_monthly.forEach((r) => { if (country !== 'All' && r.country !== country) return; byMonth[r.month] = (byMonth[r.month] || 0) + Number(r[field] || 0); });
    const months = Object.keys(byMonth).sort();
    if (months.length >= 24) {
      const ttm = months.slice(-12), prev = months.slice(-24, -12);
      const a = ttm.reduce((s, m) => s + byMonth[m], 0), b = prev.reduce((s, m) => s + byMonth[m], 0);
      const lab = (m) => NAMES[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
      rows.push({ kpi: 'last_12_months', label: lab(ttm[0]) + ' – ' + lab(ttm[11]), value: Math.round(a), growth_pct: b ? Math.round(1000 * (a / b - 1)) / 10 : null });
    }
    const bf = key_periods.filter((r) => r.key === 'black_friday').sort((x, y) => (x.year < y.year ? -1 : 1));
    if (bf.length) { const l = bf[bf.length - 1]; rows.push({ kpi: 'black_friday', label: 'Black Friday & Cyber Week ' + l.year, value: l.avg_weekly_revenue_eur, growth_pct: l.uplift_pct }); }
    return rows;
  },
});

dash.calc('weekly_series', {
  title: 'Weekly revenue and its trend',
  description: 'Weekly revenue for the selected metric and country, its growth trend (moving average centred on 52 weeks, from 26 weeks before to 26 weeks after) and the ratio between the two. The trend does not exist for the first and last 26 weeks.',
  inputs: ['rev_weekly'],
  fn: (rev_weekly) => {
    const p = dash.params();
    const field = (p.metric || 'net') === 'gross' ? 'gross_revenue_eur' : 'net_revenue_eur';
    const country = p.country || 'All';
    const by = {};
    rev_weekly.forEach((r) => { if (country !== 'All' && r.country !== country) return; by[r.week] = (by[r.week] || 0) + Number(r[field] || 0); });
    const keys = Object.keys(by).sort().filter((k) => by[k] > 0);
    const v = keys.map((k) => by[k]);
    return keys.map((k, i) => {
      let trend = null;
      if (i >= 26 && i < v.length - 26) {
        let s = 0;
        for (let j = i - 26; j <= i + 26; j++) s += (j === i - 26 || j === i + 26) ? v[j] / 2 : v[j];
        trend = s / 52;
      }
      const d = k.split('-').map(Number);
      return { week: k, year: String(d[0]), quarter: 'Q' + (Math.floor((d[1] - 1) / 3) + 1), revenue_eur: Math.round(v[i]), trend_eur: trend == null ? null : Math.round(trend), ratio: trend == null ? null : Math.round(1000 * v[i] / trend) / 1000 };
    });
  },
});

dash.calc('seasonal_index', {
  title: 'Seasonal index by quarter',
  description: 'Index per quarter (100 = reference). Growth-adjusted: average ratio of weekly revenue to its trend, quarters with at least 8 measurable weeks. Raw: average weekly revenue of the quarter divided by that of its year, quarters with at least 12 weeks. Average rows: mean of the quarters kept.',
  inputs: ['weekly_series'],
  fn: (weekly_series) => {
    const adjusted = (dash.params().reading || 'adjusted') === 'adjusted';
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    const groups = {}, years = {};
    weekly_series.forEach((r) => {
      const k = r.year + '|' + r.quarter;
      const g = groups[k] || (groups[k] = { year: r.year, quarter: r.quarter, v: [], ratio: [] });
      g.v.push(r.revenue_eur);
      if (r.ratio != null) g.ratio.push(r.ratio);
      (years[r.year] = years[r.year] || []).push(r.revenue_eur);
    });
    const rows = Object.values(groups).map((g) => {
      const n = adjusted ? g.ratio.length : g.v.length;
      return { year: g.year, quarter: g.quarter, weeks: n, kept: adjusted ? n >= 8 : n >= 12, index: n ? Math.round(adjusted ? 100 * mean(g.ratio) : 100 * mean(g.v) / mean(years[g.year])) : null };
    }).filter((r) => r.index != null);
    ['Q1', 'Q2', 'Q3', 'Q4'].forEach((q) => {
      const ok = rows.filter((r) => r.quarter === q && r.kept);
      if (ok.length) rows.push({ year: 'Average', quarter: q, weeks: ok.reduce((s, r) => s + r.weeks, 0), kept: true, index: Math.round(mean(ok.map((r) => r.index))) });
    });
    return rows;
  },
});

const RV = window.RV = (function () {
  const R = {};
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nf0 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  R.GREEN = '#50F173';
  R.GREEN_INK = '#13A346';
  R.YEAR_COLORS = { '2024': 'var(--cds-chart-muted)', '2025': 'var(--color-fg)', '2026': '#50F173' };
  R.eur = (v) => {
    if (v == null) return '—';
    const a = Math.abs(v), s = v < 0 ? '−' : '';
    if (a >= 1e6) return s + '€' + nf1.format(a / 1e6) + 'M';
    if (a >= 1e3) return s + '€' + nf1.format(a / 1e3) + 'k';
    return s + '€' + nf0.format(a);
  };
  R.eurFull = (v) => (v == null ? '—' : '€' + nf0.format(v));
  R.pct = (v) => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf1.format(Math.abs(v)) + '%');
  R.n0 = (v) => nf0.format(v);
  R.parseDay = (s) => { const p = String(s).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); };
  R.fmtMonth = (d) => MONTHS[d.getUTCMonth()] + ' ' + String(d.getUTCFullYear()).slice(2);
  R.fmtWeek = (d) => 'Week of ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  R.metricLabel = () => ((dash.params().metric || 'net') === 'gross' ? 'gross revenue' : 'net revenue');

  R.ready = (el, ids, keepText) => {
    const st = ids.map((id) => dash.data(id).status);
    if (st.includes('loading')) return false;
    el.classList.remove('dash-skeleton');
    if (st.every((s) => s === 'ok')) return true;
    if (keepText) { el.textContent = '—'; return false; }
    el.replaceChildren();
    const p = document.createElement('p');
    p.className = 'jk-err';
    p.textContent = st.some((s) => s === 'error' || s === 'missing') ? 'This data could not be loaded.' : '—';
    el.append(p);
    return false;
  };
  R.text = (name, id, pick, fmt, cls) => dash.draw(name, (el) => {
    if (!R.ready(el, [id], true)) return;
    const v = pick(dash.data(id).data);
    el.textContent = v == null || Number.isNaN(v) ? '—' : fmt(v);
    if (cls) { el.classList.remove('jk-up', 'jk-down'); const c = cls(v); if (c) el.classList.add(c); }
  });
  R.upDown = (v) => (v > 0 ? 'jk-up' : v < 0 ? 'jk-down' : null);
  R.measure = (svg, texts, cls) => {
    const g = svg.append('g').attr('visibility', 'hidden');
    let w = 0;
    texts.forEach((t) => { const n = g.append('text').attr('class', cls || null).text(t).node(); w = Math.max(w, n.getComputedTextLength() || String(t).length * 7); });
    g.remove();
    return w;
  };
  R.tip = (el) => d3.select(el).append('div').attr('class', 'jk-tip').attr('hidden', true);
  R.placeTip = (tip, el, x, y) => {
    const W = el.clientWidth, tw = tip.node().offsetWidth;
    let left = x + 12; if (left + tw > W) left = Math.max(0, x - tw - 12);
    tip.style('left', left + 'px').style('top', Math.max(0, y) + 'px');
  };

  // Horizontal grouped bars, values may be negative
  R.hbars = (el, o) => {
    el.replaceChildren();
    if (!o.cats.length) { el.textContent = 'No data.'; return; }
    const W = Math.max(260, el.clientWidth);
    const gH = o.barH || 14, gap = 3, catPad = 14;
    const bandH = o.groups.length * gH + (o.groups.length - 1) * gap;
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img').attr('aria-label', o.aria);
    const vals = [], labels = [];
    o.cats.forEach((c) => o.groups.forEach((g) => { const v = o.val(c.key, g.key); if (v != null) { vals.push(v); labels.push(o.label ? o.label(c, g, v) : o.fmt(v)); } }));
    const lw = R.measure(svg, o.cats.map((c) => c.label), 'jk-cat');
    const vw = R.measure(svg, labels, 'jk-vlabel');
    const hasNeg = vals.some((v) => v < 0);
    const m = { t: o.ref != null ? 16 : 2, r: vw + 10, b: 2, l: lw + 12 + (hasNeg ? vw + 6 : 0) };
    const H = m.t + m.b + o.cats.length * (bandH + catPad) - catPad;
    svg.attr('height', H);
    const lo = Math.min(0, d3.min(vals) || 0), hi = Math.max(0, d3.max(vals) || 0, o.ref || 0);
    const x = d3.scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([m.l, Math.max(m.l + 10, W - m.r)]);
    const x0 = x(0);
    if (hasNeg) svg.append('line').attr('x1', x0).attr('x2', x0).attr('y1', m.t - 2).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-axis)');
    const tip = R.tip(el);
    o.cats.forEach((c, i) => {
      const yc = m.t + i * (bandH + catPad);
      const sel = o.selected && o.selected === c.key;
      svg.append('text').attr('class', 'jk-cat').attr('x', lw + 4).attr('y', yc + bandH / 2).attr('dy', '0.32em').attr('text-anchor', 'end').style('font-weight', sel ? 700 : null).text(c.label);
      o.groups.forEach((g, j) => {
        const v = o.val(c.key, g.key);
        if (v == null) return;
        const yy = yc + j * (gH + gap);
        const rect = svg.append('rect').attr('x', Math.min(x(v), x0)).attr('y', yy).attr('width', Math.max(1, Math.abs(x(v) - x0))).attr('height', gH).attr('rx', 4)
          .style('fill', g.color).style('stroke', g.stroke || 'none').style('stroke-width', g.stroke ? 1.2 : 0)
          .style('opacity', o.selected && !sel ? 0.45 : 1).style('cursor', o.onClick ? 'pointer' : null)
          .on('pointermove', (ev) => {
            const p = d3.pointer(ev, el);
            tip.attr('hidden', null).selectAll('*').remove();
            tip.append('div').text(c.label + (o.groups.length > 1 ? ' · ' + g.label : ''));
            tip.append('div').attr('class', 'jk-tip-sub').text(o.tipText ? o.tipText(c, g, v) : o.fmt(v));
            R.placeTip(tip, el, p[0], p[1] - 10);
          })
          .on('pointerleave', () => tip.attr('hidden', true));
        if (o.onClick) rect.on('click', () => o.onClick(c, g));
        const txt = o.label ? o.label(c, g, v) : o.fmt(v);
        svg.append('text').attr('class', 'jk-vlabel').attr('x', v < 0 ? x(v) - 6 : x(v) + 6).attr('y', yy + gH / 2).attr('dy', '0.32em').attr('text-anchor', v < 0 ? 'end' : 'start').text(txt);
      });
    });
    if (o.ref != null) {
      const rx = x(o.ref);
      svg.append('line').attr('x1', rx).attr('x2', rx).attr('y1', m.t - 4).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '3 3');
      svg.append('text').attr('x', rx).attr('y', m.t - 6).attr('text-anchor', 'middle').text(o.refLabel || '');
    }
  };

  // Weekly timeline with shaded key periods
  R.timeline = (el, o) => {
    el.replaceChildren();
    const pts = o.points;
    if (!pts.length) { el.textContent = 'No data.'; return; }
    const W = Math.max(260, el.clientWidth), H = 280;
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', o.aria);
    const y0 = d3.scaleLinear().domain([0, d3.max(pts, (d) => Math.max(d.y, d.trend || 0)) * 1.08]).nice();
    const lw = R.measure(svg, y0.ticks(4).map(R.eur));
    const m = { t: 12, r: 12, b: 24, l: lw + 8 };
    const x = d3.scaleUtc().domain(d3.extent(pts, (d) => d.x)).range([m.l, W - m.r]);
    const y = y0.range([H - m.b, m.t]);
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).style('stroke', 'var(--cds-chart-grid)');
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', m.l - 6).attr('y', (d) => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').text(R.eur);
    const ticks = d3.utcMonth.every((W - m.l - m.r) < 480 ? 12 : 6).range(x.domain()[0], x.domain()[1]);
    svg.append('g').selectAll('text').data(ticks).join('text').attr('x', (d) => x(d)).attr('y', H - 6).attr('text-anchor', 'middle').text(R.fmtMonth);
    const bands = svg.append('g');
    o.periods.forEach((p) => {
      const a = x(R.parseDay(p.first_week)), b = x(new Date(+R.parseDay(p.last_week) + 7 * 864e5));
      const on = o.selected ? o.selected === p.key : true;
      bands.append('rect').attr('x', Math.max(m.l, a)).attr('y', m.t).attr('width', Math.max(2, Math.min(W - m.r, b) - Math.max(m.l, a))).attr('height', H - m.t - m.b)
        .style('fill', p.uplift_pct >= 0 ? R.GREEN : 'var(--cds-chart-muted)').style('opacity', on ? (o.selected ? 0.45 : 0.22) : 0.06);
      if (o.selected === p.key) svg.append('text').attr('x', Math.max(m.l, a) + 2).attr('y', m.t + 10).style('fill', 'var(--color-fg)').style('font-weight', 700).text(p.year);
    });
    const line = d3.line().defined((d) => d.y != null).x((d) => x(d.x)).y((d) => y(d.y));
    svg.append('path').datum(pts.map((d) => ({ x: d.x, y: d.trend }))).attr('d', line).style('fill', 'none').style('stroke', 'var(--cds-chart-muted)').style('stroke-width', 1.5).style('stroke-dasharray', '5 4');
    svg.append('path').datum(pts).attr('d', line).style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 1.8);
    const tip = R.tip(el);
    const rule = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-axis)').attr('visibility', 'hidden');
    const dot = svg.append('circle').attr('r', 4).style('fill', R.GREEN).style('stroke', 'var(--color-fg)').style('stroke-width', 1.5).attr('visibility', 'hidden');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', Math.max(0, W - m.l - m.r)).attr('height', H - m.t - m.b).style('fill', 'transparent')
      .on('pointermove', (ev) => {
        const t = +x.invert(d3.pointer(ev)[0]);
        const d = pts[d3.leastIndex(pts, (q) => Math.abs(+q.x - t))];
        rule.attr('x1', x(d.x)).attr('x2', x(d.x)).attr('visibility', 'visible');
        dot.attr('cx', x(d.x)).attr('cy', y(d.y)).attr('visibility', 'visible');
        tip.attr('hidden', null).selectAll('*').remove();
        tip.append('div').text(R.fmtWeek(d.x));
        tip.append('div').attr('class', 'jk-tip-sub').text('Revenue: ' + R.eurFull(d.y));
        if (d.trend != null) tip.append('div').attr('class', 'jk-tip-sub').text('Trend: ' + R.eurFull(d.trend));
        o.periods.filter((p) => +R.parseDay(p.first_week) <= +d.x && +d.x <= +R.parseDay(p.last_week)).forEach((p) => tip.append('div').attr('class', 'jk-tip-sub').text(p.period + ' (' + R.pct(p.uplift_pct) + ' vs a normal week)'));
        R.placeTip(tip, el, x(d.x), m.t);
      })
      .on('pointerleave', () => { tip.attr('hidden', true); rule.attr('visibility', 'hidden'); dot.attr('visibility', 'hidden'); });
  };
  return R;
})();

// Controls: filters only listen and set values
document.querySelectorAll('.jk-key i[data-c]').forEach((i) => { i.style.background = i.dataset.c; });
[['f-metric', 'metric'], ['f-country', 'country'], ['f-reading', 'reading'], ['f-period', 'period']].forEach(([id, name]) => {
  document.querySelectorAll('#' + id).forEach((sel) => {
    const v = dash.params()[name];
    if (v != null) sel.value = v;
    sel.addEventListener('change', () => dash.setParams({ [name]: sel.value }));
  });
});
dash.draw('f_period_sync', (el) => { el.value = dash.params().period || ''; });

const kpi = (rows, k) => rows.find((r) => r.kpi === k) || {};
dash.draw('metric_label', (el) => { el.textContent = RV.metricLabel(); });
dash.draw('metric_label_cap', (el) => { const t = RV.metricLabel(); el.textContent = t.charAt(0).toUpperCase() + t.slice(1); });
RV.text('lede_q_label', 'kpis', (r) => kpi(r, 'last_quarter').label, String);
RV.text('lede_q_value', 'kpis', (r) => kpi(r, 'last_quarter').value, RV.eur);
RV.text('lede_q_growth', 'kpis', (r) => kpi(r, 'last_quarter').growth_pct, RV.pct);
RV.text('lede_qtd_label', 'kpis', (r) => kpi(r, 'quarter_to_date').label, String);
RV.text('lede_qtd_growth', 'kpis', (r) => kpi(r, 'quarter_to_date').growth_pct, RV.pct);
RV.text('lede_bf_growth', 'kpis', (r) => kpi(r, 'black_friday').growth_pct, RV.pct);
RV.text('kpi_q_label', 'kpis', (r) => kpi(r, 'last_quarter').label, String);
RV.text('kpi_q_value', 'kpis', (r) => kpi(r, 'last_quarter').value, RV.eur);
RV.text('kpi_q_growth', 'kpis', (r) => kpi(r, 'last_quarter').growth_pct, RV.pct, RV.upDown);
RV.text('kpi_qtd_label', 'kpis', (r) => kpi(r, 'quarter_to_date').label, String);
RV.text('kpi_qtd_value', 'kpis', (r) => kpi(r, 'quarter_to_date').value, RV.eur);
RV.text('kpi_qtd_growth', 'kpis', (r) => kpi(r, 'quarter_to_date').growth_pct, RV.pct, RV.upDown);
RV.text('kpi_ttm_label', 'kpis', (r) => kpi(r, 'last_12_months').label, String);
RV.text('kpi_ttm_value', 'kpis', (r) => kpi(r, 'last_12_months').value, RV.eur);
RV.text('kpi_ttm_growth', 'kpis', (r) => kpi(r, 'last_12_months').growth_pct, RV.pct, RV.upDown);
RV.text('kpi_bf_label', 'kpis', (r) => kpi(r, 'black_friday').label, String);
RV.text('kpi_bf_value', 'kpis', (r) => kpi(r, 'black_friday').growth_pct, RV.pct, RV.upDown);
RV.text('kpi_bf_weekly', 'kpis', (r) => kpi(r, 'black_friday').value, RV.eur);

dash.draw('chart_yoy', (el) => {
  if (!RV.ready(el, ['quarterly'])) return;
  const rows = dash.data('quarterly').data;
  const years = Array.from(new Set(rows.map((r) => r.year))).sort();
  const get = (q, y) => rows.find((r) => r.quarter === q && r.year === y);
  RV.hbars(el, {
    cats: ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => ({ key: q, label: q })),
    groups: years.map((y) => ({ key: y, label: y, color: RV.YEAR_COLORS[y] || 'var(--cds-chart-muted)', stroke: y === '2026' ? 'var(--color-fg)' : null })),
    val: (q, y) => { const r = get(q, y); return r ? r.revenue_eur : null; },
    fmt: RV.eur, barH: 16,
    label: (c, g, v) => { const r = get(c.key, g.key); return RV.eur(v) + (r.partial ? ' (' + r.months_label + ')' : '') + (r.yoy_growth_pct != null ? '  ' + RV.pct(r.yoy_growth_pct) : ''); },
    tipText: (c, g, v) => { const r = get(c.key, g.key); return RV.eurFull(v) + (r.partial ? ' · ' + r.months_label + ' only' : '') + (r.yoy_growth_pct != null ? ' · ' + RV.pct(r.yoy_growth_pct) + ' vs the same months of ' + (Number(r.year) - 1) : ''); },
    aria: 'Horizontal bars: revenue of each calendar quarter, one bar per year, with growth versus the same months of the previous year',
  });
});

dash.draw('tbl_yoy', (tb) => {
  const d = dash.data('yoy_table');
  if (d.status !== 'ok') { tb.replaceChildren(); return; }
  tb.replaceChildren(...d.data.map((r) => {
    const tr = document.createElement('tr');
    const cells = [r.quarter, RV.eur(r.revenue_2024_eur), RV.eur(r.revenue_2025_eur), RV.eur(r.revenue_2026_eur) + (r.note_2026 ? ' *' : ''), RV.pct(r.growth_2025_pct), RV.pct(r.growth_2026_pct)];
    cells.forEach((t, i) => {
      const td = document.createElement('td'); td.textContent = t;
      if (i >= 4) { const v = i === 4 ? r.growth_2025_pct : r.growth_2026_pct; if (v != null) td.className = v >= 0 ? 'jk-up' : 'jk-down'; }
      tr.append(td);
    });
    return tr;
  }));
});

dash.draw('chart_timeline', (el) => {
  if (!RV.ready(el, ['weekly_series', 'key_periods'])) return;
  const rows = dash.data('weekly_series').data;
  RV.timeline(el, {
    points: rows.map((r) => ({ x: RV.parseDay(r.week), y: r.revenue_eur, trend: r.trend_eur })),
    periods: dash.data('key_periods').data, selected: dash.params().period || '',
    aria: 'Weekly revenue line with its trend and shaded key retail periods',
  });
});

dash.draw('chart_periods', (el) => {
  if (!RV.ready(el, ['key_periods'])) return;
  const rows = dash.data('key_periods').data;
  const order = ['black_friday', 'christmas', 'fr_winter_sales', 'fr_summer_sales', 'prime_day', 'back_to_school', 'august_slowdown', 'year_end_lull'];
  const keys = order.filter((k) => rows.some((r) => r.key === k));
  const years = Array.from(new Set(rows.map((r) => r.year))).sort();
  const get = (k, y) => rows.find((r) => r.key === k && r.year === y);
  RV.hbars(el, {
    cats: keys.map((k) => ({ key: k, label: get(k, rows.find((r) => r.key === k).year).period })),
    groups: years.map((y) => ({ key: y, label: y, color: RV.YEAR_COLORS[y] || 'var(--cds-chart-muted)', stroke: y === '2026' ? 'var(--color-fg)' : null })),
    val: (k, y) => { const r = get(k, y); return r ? r.uplift_pct : null; },
    fmt: RV.pct, barH: 12, selected: dash.params().period || '',
    tipText: (c, g, v) => { const r = get(c.key, g.key); return RV.pct(v) + ' · ' + RV.eurFull(r.avg_weekly_revenue_eur) + ' per week vs ' + RV.eurFull(r.normal_week_eur) + ' in a normal week · ' + r.weeks + ' week(s)'; },
    onClick: (c) => { const cur = dash.params().period || ''; dash.setParams({ period: cur === c.key ? '' : c.key }); },
    aria: 'Diverging horizontal bars: revenue uplift of each key retail period versus a normal week, one bar per year',
  });
});

dash.draw('chart_index', (el) => {
  if (!RV.ready(el, ['seasonal_index'])) return;
  const rows = dash.data('seasonal_index').data;
  const years = Array.from(new Set(rows.filter((r) => r.kept && r.year !== 'Average').map((r) => r.year))).sort();
  const get = (q, y) => { const r = rows.find((x) => x.quarter === q && x.year === y && x.kept); return r ? r.index : null; };
  RV.hbars(el, {
    cats: ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => ({ key: q, label: q })),
    groups: years.map((y) => ({ key: y, label: y, color: RV.YEAR_COLORS[y] || 'var(--cds-chart-muted)', stroke: y === '2026' ? 'var(--color-fg)' : null })).concat([{ key: 'Average', label: 'Average', color: RV.GREEN_INK }]),
    val: get, fmt: RV.n0, barH: 12, ref: 100, refLabel: '100',
    tipText: (c, g, v) => { const r = rows.find((x) => x.quarter === c.key && x.year === g.key); return 'Index ' + RV.n0(v) + ' · ' + r.weeks + ' weeks'; },
    aria: 'Horizontal bars: seasonal index of each quarter by year and on average',
  });
});
dash.draw('legend_index', (el) => {
  const d = dash.data('seasonal_index');
  if (d.status !== 'ok') { el.replaceChildren(); return; }
  const years = Array.from(new Set(d.data.filter((r) => r.kept && r.year !== 'Average').map((r) => r.year))).sort();
  el.replaceChildren(...years.map((y) => [y, RV.YEAR_COLORS[y]]).concat([['Average', RV.GREEN_INK]]).map(([t, c]) => {
    const s = document.createElement('span'); s.className = 'jk-key';
    const i = document.createElement('i'); i.style.background = c; s.append(i); s.append(document.createTextNode(t)); return s;
  }));
});
const idx = (rows, q) => { const r = rows.find((x) => x.year === 'Average' && x.quarter === q); return r ? r.index : null; };
const strongest = (rows) => rows.filter((x) => x.year === 'Average').reduce((a, r) => (!a || r.index > a.index ? r : a), null);
const weakest = (rows) => rows.filter((x) => x.year === 'Average').reduce((a, r) => (!a || r.index < a.index ? r : a), null);
RV.text('idx_strong_q', 'seasonal_index', (r) => (strongest(r) || {}).quarter, String);
RV.text('idx_strong_v', 'seasonal_index', (r) => (strongest(r) || {}).index, RV.n0);
RV.text('idx_weak_q', 'seasonal_index', (r) => (weakest(r) || {}).quarter, String);
RV.text('idx_weak_v', 'seasonal_index', (r) => (weakest(r) || {}).index, RV.n0);
