-- Queries behind the net revenue dashboard. Year-over-year growth, key retail periods and the
-- seasonal index are computed from these two tables in dashboards/revenue_dashboard.js.

-- ---------------------------------------------------------------------
-- rev_monthly: Monthly revenue by country
-- Per calendar month and country: non-cancelled purchases, gross revenue (commissions) and net revenue (commissions minus cashback), EUR.
-- ---------------------------------------------------------------------
SELECT FORMAT_DATE('%Y-%m', DATE(purchased_at)) AS month, user_country AS country,
  COUNT(*) AS purchases,
  ROUND(CAST(SUM(commission_amount_eur) AS FLOAT64)) AS gross_revenue_eur,
  ROUND(CAST(SUM(net_margin_eur) AS FLOAT64)) AS net_revenue_eur
FROM `joko-project.joko_staging.stg_purchases`
WHERE NOT is_excluded_from_kpi AND status != 'cancelled'
  AND DATE(purchased_at) BETWEEN '2024-01-01' AND '2026-11-30'
GROUP BY 1, 2
ORDER BY 1, 2;

-- ---------------------------------------------------------------------
-- rev_weekly: Weekly revenue by country
-- Per week (Monday) and country: gross and net revenue of non-cancelled purchases, EUR.
-- ---------------------------------------------------------------------
SELECT FORMAT_DATE('%Y-%m-%d', DATE_TRUNC(DATE(purchased_at), WEEK(MONDAY))) AS week, user_country AS country,
  ROUND(CAST(SUM(commission_amount_eur) AS FLOAT64)) AS gross_revenue_eur,
  ROUND(CAST(SUM(net_margin_eur) AS FLOAT64)) AS net_revenue_eur
FROM `joko-project.joko_staging.stg_purchases`
WHERE NOT is_excluded_from_kpi AND status != 'cancelled'
  AND DATE(purchased_at) BETWEEN '2024-01-01' AND '2026-11-29'
GROUP BY 1, 2
ORDER BY 1, 2;
