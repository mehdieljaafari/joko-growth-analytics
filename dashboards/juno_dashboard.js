['juno_monthly', 'juno_weekly', 'juno_funnel', 'juno_ab_test', 'juno_retention', 'juno_selection', 'juno_channels', 'revenue_by_channel'].forEach((id) => {
  dash.loader(id, { description: 'Reads the BigQuery answer (schema and rows) into rows.', fn: ({ answer, read }) => read.bigquery(answer) });
});

dash.calc('monthly', {
  title: 'Juno by month for the selected country',
  description: 'Rows of the monthly Juno table for the country filter (France + United States uses the All rows).',
  inputs: ['juno_monthly'],
  fn: (juno_monthly) => {
    const c = dash.params().country || 'All';
    return juno_monthly.filter((r) => r.country === c).sort((a, b) => (a.month < b.month ? -1 : 1));
  },
});

dash.calc('kpis', {
  title: 'Headline figures',
  description: 'Share of net revenue made through Juno in the last full month and a year earlier; net revenue through Juno over the last 12 months and its share; share of active users who talked to Juno in the last month.',
  inputs: ['monthly'],
  fn: (monthly) => {
    if (!monthly.length) return [];
    const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const lab = (m) => NAMES[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
    const last = monthly[monthly.length - 1];
    const ya = (Number(last.month.slice(0, 4)) - 1) + last.month.slice(4);
    const prev = monthly.find((r) => r.month === ya);
    const t12 = monthly.slice(-12);
    const jn = t12.reduce((s, r) => s + Number(r.juno_net_revenue_eur), 0);
    const all = t12.reduce((s, r) => s + Number(r.net_revenue_eur), 0);
    return [
      { kpi: 'share_month', label: lab(last.month), value: Number(last.pct_net_revenue_juno), compare: prev ? Number(prev.pct_net_revenue_juno) : null, compare_label: prev ? lab(prev.month) : '' },
      { kpi: 'net_12m', label: lab(t12[0].month) + ' – ' + lab(last.month), value: Math.round(jn), compare: all ? Math.round(1000 * jn / all) / 10 : null, compare_label: 'of all net revenue' },
      { kpi: 'adoption', label: lab(last.month), value: Number(last.pct_adoption), compare: prev ? Number(prev.pct_adoption) : null, compare_label: prev ? lab(prev.month) : '' },
    ];
  },
});

dash.calc('by_version', {
  title: 'Shopping conversations by Juno version',
  description: 'For the selected country: share of shopping conversations with a click to a merchant and with a purchase, and average basket of those purchases, Juno 1.x versus Juno 2.0.',
  inputs: ['juno_funnel'],
  fn: (juno_funnel) => {
    const c = dash.params().country || 'All';
    const g = {};
    juno_funnel.forEach((r) => {
      if (c !== 'All' && r.country !== c) return;
      const v = g[r.version] || (g[r.version] = { version: r.version, conversations: 0, with_click: 0, with_purchase: 0, basket_sum: 0 });
      v.conversations += Number(r.conversations); v.with_click += Number(r.with_click); v.with_purchase += Number(r.with_purchase);
      v.basket_sum += Number(r.avg_basket_eur || 0) * Number(r.with_purchase);
    });
    return Object.values(g).sort((a, b) => (a.version < b.version ? -1 : 1)).map((v) => ({
      version: v.version, conversations: v.conversations,
      pct_click: Math.round(1000 * v.with_click / v.conversations) / 10,
      pct_purchase: Math.round(1000 * v.with_purchase / v.conversations) / 10,
      avg_basket_eur: v.with_purchase ? Math.round(v.basket_sum / v.with_purchase) : null,
    }));
  },
});

const diffCI = (x1, n1, x0, n0) => {
  const p1 = x1 / n1, p0 = x0 / n0, d = p1 - p0;
  const se = Math.sqrt(p1 * (1 - p1) / n1 + p0 * (1 - p0) / n0);
  const r = (v) => Math.round(1000 * v) / 10;
  return { treatment_pct: r(p1), control_pct: r(p0), diff_pts: r(d), ci_low_pts: r(d - 1.96 * se), ci_high_pts: r(d + 1.96 * se), significant: Math.abs(d) > 1.96 * se };
};

dash.calc('ab_results', {
  title: 'Onboarding A/B test results',
  description: 'Experiment exp_2026_04_juno_onboarding (new users randomly shown Juno at onboarding or not), for the selected country: rate in each group, difference in points and its 95% confidence interval (normal approximation).',
  inputs: ['juno_ab_test'],
  fn: (juno_ab_test) => {
    const c = dash.params().country || 'All';
    const s = { control: { n: 0, p: 0, j: 0 }, treatment: { n: 0, p: 0, j: 0 } };
    juno_ab_test.forEach((r) => {
      if (c !== 'All' && r.country !== c) return;
      const g = s[r.variant]; if (!g) return;
      g.n += Number(r.users); g.p += Number(r.purchase_30d); g.j += Number(r.juno_30d);
    });
    if (!s.control.n || !s.treatment.n) return [];
    return [
      Object.assign({ metric: 'first_purchase_30d', label: 'First purchase within 30 days', control_users: s.control.n, treatment_users: s.treatment.n }, diffCI(s.treatment.p, s.treatment.n, s.control.p, s.control.n)),
      Object.assign({ metric: 'juno_30d', label: 'Talked to Juno within 30 days', control_users: s.control.n, treatment_users: s.treatment.n }, diffCI(s.treatment.j, s.treatment.n, s.control.j, s.control.n)),
    ];
  },
});

dash.calc('stickiness', {
  title: 'Customer stickiness: observed gap versus test result',
  description: 'For users who signed up from July 2025 to August 2026, over their first 90 days. Observed gap: users who talked to Juno in their first 14 days minus those who did not. Test effect: treatment minus control of the onboarding A/B test, with a 95% confidence interval for rates (none for revenue per user).',
  inputs: ['juno_retention'],
  fn: (juno_retention) => {
    const g = {}; juno_retention.forEach((r) => { g[r.group] = r; });
    const need = ['observed_juno', 'observed_no_juno', 'ab_control', 'ab_treatment'];
    if (!need.every((k) => g[k])) return [];
    const M = [
      ['pct_active_d31_60', 'Active in days 31–60', true],
      ['pct_active_d61_90', 'Active in days 61–90', true],
      ['pct_repeat_purchase_90d', 'Two or more purchases in 90 days', true],
      ['net_revenue_per_user_90d_eur', 'Net revenue per user in 90 days (€)', false],
    ];
    return M.map(([f, label, isRate]) => {
      const v = (k) => Number(g[k][f]);
      const row = { metric: f, label, is_rate: isRate, juno_users: v('observed_juno'), non_juno_users: v('observed_no_juno'), control: v('ab_control'), treatment: v('ab_treatment') };
      row.observed_gap = Math.round(100 * (row.juno_users - row.non_juno_users)) / 100;
      row.test_effect = Math.round(100 * (row.treatment - row.control)) / 100;
      if (isRate) {
        const n1 = Number(g.ab_treatment.users), n0 = Number(g.ab_control.users);
        const ci = diffCI(row.treatment / 100 * n1, n1, row.control / 100 * n0, n0);
        row.ci_low = ci.ci_low_pts; row.ci_high = ci.ci_high_pts; row.significant = ci.significant;
      } else { row.ci_low = null; row.ci_high = null; row.significant = null; }
      return row;
    });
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
          .style('fill', o.catColor ? o.catColor(c, g) : g.color).style('stroke', g.stroke || 'none').style('stroke-width', g.stroke ? 1.2 : 0)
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

  // Weekly line with an optional launch marker
  R.line = (el, o) => {
    el.replaceChildren();
    const pts = o.points.filter((d) => d.y != null);
    if (!pts.length) { el.textContent = 'No data.'; return; }
    const W = Math.max(260, el.clientWidth), H = o.height || 230;
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', o.aria);
    const y0 = d3.scaleLinear().domain([0, d3.max(pts, (d) => d.y) * 1.12]).nice();
    const m = { t: 14, r: 12, b: 24, l: R.measure(svg, y0.ticks(4).map(o.yFmt)) + 8 };
    const x = d3.scaleUtc().domain(d3.extent(pts, (d) => d.x)).range([m.l, W - m.r]);
    const y = y0.range([H - m.b, m.t]);
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (d) => y(d)).attr('y2', (d) => y(d)).style('stroke', 'var(--cds-chart-grid)');
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', m.l - 6).attr('y', (d) => y(d)).attr('dy', '0.32em').attr('text-anchor', 'end').text(o.yFmt);
    const ticks = d3.utcMonth.every((W - m.l - m.r) < 420 ? 6 : 3).range(x.domain()[0], x.domain()[1]);
    svg.append('g').selectAll('text').data(ticks).join('text').attr('x', (d) => x(d)).attr('y', H - 6).attr('text-anchor', 'middle').text(R.fmtMonth);
    if (o.marker) {
      const mx = x(o.marker.x);
      svg.append('rect').attr('x', mx).attr('y', m.t).attr('width', Math.max(0, W - m.r - mx)).attr('height', H - m.t - m.b).style('fill', R.GREEN).style('opacity', 0.12);
      svg.append('line').attr('x1', mx).attr('x2', mx).attr('y1', m.t - 4).attr('y2', H - m.b).style('stroke', 'var(--color-fg)').style('stroke-dasharray', '3 3');
      svg.append('text').attr('x', mx + 4).attr('y', m.t + 6).style('fill', 'var(--color-fg)').style('font-weight', 700).text(o.marker.label);
    }
    const line = d3.line().x((d) => x(d.x)).y((d) => y(d.y));
    svg.append('path').datum(pts).attr('d', line).style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 2);
    const tip = R.tip(el);
    const dot = svg.append('circle').attr('r', 4).style('fill', R.GREEN).style('stroke', 'var(--color-fg)').style('stroke-width', 1.5).attr('visibility', 'hidden');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', Math.max(0, W - m.l - m.r)).attr('height', H - m.t - m.b).style('fill', 'transparent')
      .on('pointermove', (ev) => {
        const t = +x.invert(d3.pointer(ev)[0]);
        const d = pts[d3.leastIndex(pts, (q) => Math.abs(+q.x - t))];
        dot.attr('cx', x(d.x)).attr('cy', y(d.y)).attr('visibility', 'visible');
        tip.attr('hidden', null).selectAll('*').remove();
        tip.append('div').text(R.fmtWeek(d.x));
        o.tipLines(d).forEach((s) => tip.append('div').attr('class', 'jk-tip-sub').text(s));
        R.placeTip(tip, el, x(d.x), m.t);
      })
      .on('pointerleave', () => { tip.attr('hidden', true); dot.attr('visibility', 'hidden'); });
  };

  return R;
})();


RV.p1 = (v) => (v == null ? '—' : new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v) + '%');
RV.pts = (v) => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(v)) + ' pts');
RV.eur2 = (v) => (v == null ? '—' : (v < 0 ? '−€' : '€') + new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v)));
const LAUNCH = RV.parseDay('2026-03-09');
const MUTED = 'var(--cds-chart-muted)';

document.querySelectorAll('.jk-key i[data-c]').forEach((i) => { i.style.background = i.dataset.c; });
document.querySelectorAll('#f-country').forEach((sel) => {
  const v = dash.params().country; if (v != null) sel.value = v;
  sel.addEventListener('change', () => dash.setParams({ country: sel.value }));
});

const kpi = (rows, k) => rows.find((r) => r.kpi === k) || {};
const ver = (rows, v) => rows.find((r) => r.version === v) || {};
const ab = (rows, k) => rows.find((r) => r.metric === k) || {};
const st = (rows, k) => rows.find((r) => r.metric === k) || {};

RV.text('lede_share', 'kpis', (r) => kpi(r, 'share_month').value, RV.p1);
RV.text('lede_share_prev', 'kpis', (r) => kpi(r, 'share_month').compare, RV.p1);
RV.text('lede_12m', 'kpis', (r) => kpi(r, 'net_12m').value, RV.eur);
RV.text('lede_conv_old', 'by_version', (r) => ver(r, 'Juno 1.x').pct_purchase, RV.p1);
RV.text('lede_conv_new', 'by_version', (r) => ver(r, 'Juno 2.0').pct_purchase, RV.p1);
RV.text('lede_gap', 'stickiness', (r) => st(r, 'pct_repeat_purchase_90d').observed_gap, RV.pts);
RV.text('lede_effect', 'stickiness', (r) => st(r, 'pct_repeat_purchase_90d').test_effect, RV.pts);

RV.text('kpi_share', 'kpis', (r) => kpi(r, 'share_month').value, RV.p1);
RV.text('kpi_share_label', 'kpis', (r) => kpi(r, 'share_month').label, String);
RV.text('kpi_share_prev', 'kpis', (r) => kpi(r, 'share_month').compare, RV.p1);
RV.text('kpi_share_prev_label', 'kpis', (r) => kpi(r, 'share_month').compare_label, String);
RV.text('kpi_12m', 'kpis', (r) => kpi(r, 'net_12m').value, RV.eur);
RV.text('kpi_12m_label', 'kpis', (r) => kpi(r, 'net_12m').label, String);
RV.text('kpi_12m_share', 'kpis', (r) => kpi(r, 'net_12m').compare, RV.p1);
RV.text('kpi_conv', 'by_version', (r) => ver(r, 'Juno 2.0').pct_purchase, RV.p1);
RV.text('kpi_conv_old', 'by_version', (r) => ver(r, 'Juno 1.x').pct_purchase, RV.p1);
RV.text('kpi_ab', 'ab_results', (r) => ab(r, 'first_purchase_30d').diff_pts, RV.pts, RV.upDown);
RV.text('kpi_ab_low', 'ab_results', (r) => ab(r, 'first_purchase_30d').ci_low_pts, RV.pts);
RV.text('kpi_ab_high', 'ab_results', (r) => ab(r, 'first_purchase_30d').ci_high_pts, RV.pts);

dash.draw('chart_share', (el) => {
  if (!RV.ready(el, ['juno_weekly'])) return;
  RV.line(el, {
    points: dash.data('juno_weekly').data.map((r) => ({ x: RV.parseDay(r.week), y: Number(r.pct_net_revenue_juno), r })),
    yFmt: (v) => v + '%', marker: { x: LAUNCH, label: 'Juno 2.0' },
    tipLines: (d) => ['Share of net revenue via Juno: ' + RV.p1(d.y), 'Net revenue via Juno: ' + RV.eurFull(d.r.juno_net_revenue_eur), 'All net revenue: ' + RV.eurFull(d.r.net_revenue_eur)],
    aria: 'Line chart: weekly share of net revenue made through Juno, with the Juno 2.0 launch marked',
  });
});
dash.draw('chart_conv', (el) => {
  if (!RV.ready(el, ['juno_weekly'])) return;
  RV.line(el, {
    points: dash.data('juno_weekly').data.map((r) => ({ x: RV.parseDay(r.week), y: Number(r.pct_conversion), r })),
    yFmt: (v) => v + '%', marker: { x: LAUNCH, label: 'Juno 2.0' },
    tipLines: (d) => ['Conversations ending in a purchase: ' + RV.p1(d.y), RV.n0(d.r.converted_conversations) + ' of ' + RV.n0(d.r.shopping_conversations) + ' shopping conversations', RV.n0(d.r.juno_users) + ' users talked to Juno'],
    aria: 'Line chart: weekly share of shopping conversations with Juno that end in a purchase, with the Juno 2.0 launch marked',
  });
});
dash.draw('chart_users', (el) => {
  if (!RV.ready(el, ['juno_weekly'])) return;
  RV.line(el, {
    points: dash.data('juno_weekly').data.map((r) => ({ x: RV.parseDay(r.week), y: Number(r.juno_users), r })),
    yFmt: RV.n0, marker: { x: LAUNCH, label: 'Juno 2.0' },
    tipLines: (d) => [RV.n0(d.y) + ' users had a shopping conversation', RV.n0(d.r.shopping_conversations) + ' conversations'],
    aria: 'Line chart: weekly number of users having a shopping conversation with Juno',
  });
});

dash.draw('chart_version', (el) => {
  if (!RV.ready(el, ['by_version'])) return;
  const rows = dash.data('by_version').data;
  RV.hbars(el, {
    cats: [{ key: 'pct_click', label: 'Clicked through to a merchant' }, { key: 'pct_purchase', label: 'Ended in a purchase' }],
    groups: rows.map((r) => ({ key: r.version, label: r.version, color: r.version === 'Juno 2.0' ? RV.GREEN : MUTED, stroke: r.version === 'Juno 2.0' ? 'var(--color-fg)' : null })),
    val: (c, v) => { const r = rows.find((x) => x.version === v); return r ? r[c] : null; },
    fmt: RV.p1, barH: 18,
    tipText: (c, g, v) => { const r = rows.find((x) => x.version === g.key); return RV.p1(v) + ' of ' + RV.n0(r.conversations) + ' shopping conversations · average basket ' + RV.eurFull(r.avg_basket_eur); },
    aria: 'Horizontal bars: click-through and purchase rates of shopping conversations, Juno 1.x versus Juno 2.0',
  });
});

dash.draw('chart_channel_value', (el) => {
  if (!RV.ready(el, ['revenue_by_channel'])) return;
  const rows = dash.data('revenue_by_channel').data.slice().sort((a, b) => b.avg_net_revenue_per_purchase_eur - a.avg_net_revenue_per_purchase_eur);
  RV.hbars(el, {
    cats: rows.map((r) => ({ key: r.channel, label: r.channel })),
    groups: [{ key: 'v', label: 'Net revenue per purchase', color: MUTED }],
    val: (c) => Number(rows.find((r) => r.channel === c).avg_net_revenue_per_purchase_eur),
    fmt: RV.eur2, barH: 16,
    catColor: (c) => (c.key === 'Juno' ? RV.GREEN : MUTED),
    tipText: (c) => { const r = rows.find((x) => x.channel === c.key); return RV.eur2(r.avg_net_revenue_per_purchase_eur) + ' per validated purchase · basket ' + RV.eurFull(r.avg_basket_eur) + ' · ' + RV.p1(r.pct_cancelled) + ' cancelled · ' + RV.n0(r.decided_purchases) + ' purchases'; },
    aria: 'Horizontal bars: average net revenue of a validated purchase by purchase channel in 2026',
  });
});

const STICK_RATES = ['pct_active_d31_60', 'pct_active_d61_90', 'pct_repeat_purchase_90d'];
dash.draw('chart_stick_observed', (el) => {
  if (!RV.ready(el, ['stickiness'])) return;
  const rows = dash.data('stickiness').data.filter((r) => STICK_RATES.includes(r.metric));
  RV.hbars(el, {
    cats: rows.map((r) => ({ key: r.metric, label: r.label })),
    groups: [{ key: 'non_juno_users', label: 'Did not talk to Juno in first 14 days', color: MUTED }, { key: 'juno_users', label: 'Talked to Juno in first 14 days', color: RV.GREEN, stroke: 'var(--color-fg)' }],
    val: (c, g) => rows.find((r) => r.metric === c)[g], fmt: RV.p1, barH: 14,
    aria: 'Horizontal bars: retention and repeat purchase of users who talked to Juno early versus those who did not',
  });
});
dash.draw('chart_stick_test', (el) => {
  if (!RV.ready(el, ['stickiness'])) return;
  const rows = dash.data('stickiness').data.filter((r) => STICK_RATES.includes(r.metric));
  RV.hbars(el, {
    cats: rows.map((r) => ({ key: r.metric, label: r.label })),
    groups: [{ key: 'control', label: 'Control (no Juno at onboarding)', color: MUTED }, { key: 'treatment', label: 'Treatment (Juno at onboarding)', color: RV.GREEN, stroke: 'var(--color-fg)' }],
    val: (c, g) => rows.find((r) => r.metric === c)[g], fmt: RV.p1, barH: 14,
    tipText: (c, g, v) => { const r = rows.find((x) => x.metric === c.key); return RV.p1(v) + ' · difference ' + RV.pts(r.test_effect) + ', 95% CI ' + RV.pts(r.ci_low) + ' to ' + RV.pts(r.ci_high); },
    aria: 'Horizontal bars: retention and repeat purchase in the control and treatment groups of the onboarding test',
  });
});
dash.draw('tbl_stick', (tb) => {
  const d = dash.data('stickiness');
  if (d.status !== 'ok') { tb.replaceChildren(); return; }
  tb.replaceChildren(...d.data.map((r) => {
    const tr = document.createElement('tr');
    const f = r.is_rate ? RV.pts : RV.eur2;
    const v = r.is_rate ? RV.p1 : RV.eur2;
    [r.label, v(r.non_juno_users) + ' → ' + v(r.juno_users), f(r.observed_gap), v(r.control) + ' → ' + v(r.treatment), f(r.test_effect), r.is_rate ? RV.pts(r.ci_low) + ' to ' + RV.pts(r.ci_high) : 'not tested'].forEach((t, i) => {
      const td = document.createElement('td'); td.textContent = t;
      if (i === 2) td.className = 'jk-up';
      tr.append(td);
    });
    return tr;
  }));
});

dash.draw('tbl_ab', (tb) => {
  const d = dash.data('ab_results');
  if (d.status !== 'ok') { tb.replaceChildren(); return; }
  tb.replaceChildren(...d.data.map((r) => {
    const tr = document.createElement('tr');
    [r.label, RV.p1(r.control_pct), RV.p1(r.treatment_pct), RV.pts(r.diff_pts), RV.pts(r.ci_low_pts) + ' to ' + RV.pts(r.ci_high_pts)].forEach((t, i) => {
      const td = document.createElement('td'); td.textContent = t;
      if (i === 3 && r.significant) td.className = 'jk-up';
      tr.append(td);
    });
    return tr;
  }));
});

dash.draw('chart_selection', (el) => {
  if (!RV.ready(el, ['juno_selection'])) return;
  const rows = dash.data('juno_selection').data.slice().sort((a, b) => a.bucket_order - b.bucket_order);
  RV.hbars(el, {
    cats: rows.map((r) => ({ key: r.bucket, label: r.bucket === 'None' ? 'No conversation' : r.bucket + ' conversation' + (r.bucket === '1' ? '' : 's') })),
    groups: [{ key: 'non', label: 'Purchases outside Juno', color: 'var(--color-fg)' }, { key: 'juno', label: 'Purchases through Juno', color: RV.GREEN }],
    val: (c, g) => { const r = rows.find((x) => x.bucket === c); return Number(g === 'non' ? r.avg_purchases_outside_juno : r.avg_purchases_via_juno); },
    fmt: (v) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(v), barH: 12,
    tipText: (c, g, v) => { const r = rows.find((x) => x.bucket === c.key); return v.toFixed(2) + ' purchases per user · ' + RV.n0(r.users) + ' users · ' + r.avg_sessions + ' app sessions on average'; },
    aria: 'Horizontal bars: average purchases in the first 180 days, outside and through Juno, by number of Juno conversations',
  });
});

dash.draw('chart_channels', (el) => {
  if (!RV.ready(el, ['juno_channels'])) return;
  const rows = dash.data('juno_channels').data;
  const chans = Array.from(new Set(rows.map((r) => r.channel)));
  const avg = (c) => { const s = rows.filter((r) => r.channel === c); return s.reduce((a, r) => a + Number(r.adopters_90d), 0) / s.reduce((a, r) => a + Number(r.users), 0); };
  chans.sort((a, b) => avg(b) - avg(a));
  RV.hbars(el, {
    cats: chans.map((c) => ({ key: c, label: c })),
    groups: [{ key: 'FR', label: 'France', color: 'var(--color-fg)' }, { key: 'US', label: 'United States', color: RV.GREEN, stroke: 'var(--color-fg)' }],
    val: (c, g) => { const r = rows.find((x) => x.channel === c && x.country === g); return r ? Number(r.pct_adoption_90d) : null; },
    fmt: RV.p1, barH: 12,
    tipText: (c, g, v) => { const r = rows.find((x) => x.channel === c.key && x.country === g.key); return RV.p1(v) + ' of ' + RV.n0(r.users) + ' new users talked to Juno within 90 days'; },
    aria: 'Horizontal bars: share of new users who talked to Juno within 90 days, by acquisition channel and country',
  });
});
