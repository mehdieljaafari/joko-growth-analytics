-- Queries behind the Juno dashboard (revenue and customer stickiness).
-- They read the cleaned views of sql/01_staging.sql. Cancelled purchases are excluded everywhere.

-- ---------------------------------------------------------------------
-- juno_monthly: Juno adoption and revenue share by month
-- Per month and country (plus All): active users, users who talked to Juno, purchases, net revenue and net revenue made through Juno. Internal, test and banned accounts excluded; cancelled purchases excluded.
-- ---------------------------------------------------------------------
WITH act AS (
  SELECT DATE_TRUNC(DATE(s.started_at), MONTH) AS month, u.country, s.user_id
  FROM `joko-project.joko_staging.stg_app_sessions` s
  JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
  WHERE NOT s.is_excluded_from_kpi AND DATE(s.started_at) BETWEEN '2025-06-01' AND '2026-11-30'
  GROUP BY 1, 2, 3
),
jm AS (
  SELECT DISTINCT DATE_TRUNC(DATE(started_at), MONTH) AS month, user_id
  FROM `joko-project.joko_staging.stg_juno_conversations`
  WHERE NOT is_excluded_from_kpi
),
ad AS (
  SELECT act.month, act.country, COUNT(*) AS active_users, COUNTIF(jm.user_id IS NOT NULL) AS juno_active_users
  FROM act LEFT JOIN jm USING (month, user_id)
  GROUP BY 1, 2
),
pu AS (
  SELECT DATE_TRUNC(DATE(purchased_at), MONTH) AS month, user_country AS country,
    COUNT(*) AS purchases, COUNTIF(source = 'juno') AS juno_purchases,
    SUM(net_margin_eur) AS net_revenue_eur, SUM(IF(source = 'juno', net_margin_eur, 0)) AS juno_net_revenue_eur
  FROM `joko-project.joko_staging.stg_purchases`
  WHERE NOT is_excluded_from_kpi AND status != 'cancelled'
    AND DATE(purchased_at) BETWEEN '2025-06-01' AND '2026-11-30'
  GROUP BY 1, 2
),
j AS (SELECT * FROM ad JOIN pu USING (month, country)),
t AS (
  SELECT month, country, active_users, juno_active_users, purchases, juno_purchases, net_revenue_eur, juno_net_revenue_eur FROM j
  UNION ALL
  SELECT month, 'All', SUM(active_users), SUM(juno_active_users), SUM(purchases), SUM(juno_purchases), SUM(net_revenue_eur), SUM(juno_net_revenue_eur)
  FROM j GROUP BY 1
)
SELECT
  FORMAT_DATE('%Y-%m', month) AS month, country, active_users, juno_active_users,
  ROUND(100 * juno_active_users / active_users, 1) AS pct_adoption,
  purchases, juno_purchases,
  ROUND(CAST(net_revenue_eur AS FLOAT64)) AS net_revenue_eur,
  ROUND(CAST(juno_net_revenue_eur AS FLOAT64)) AS juno_net_revenue_eur,
  ROUND(CAST(100 * juno_net_revenue_eur / net_revenue_eur AS FLOAT64), 1) AS pct_net_revenue_juno
FROM t
ORDER BY country, month;

-- ---------------------------------------------------------------------
-- juno_weekly: Juno week by week
-- Per week (starting Monday) since Juno launched, all countries: users with a shopping conversation, conversations ending in a purchase, purchases and net revenue made through Juno. Last full week: week of 23 November 2026.
-- ---------------------------------------------------------------------
WITH pc AS (
  SELECT DISTINCT juno_conversation_id AS conversation_id
  FROM `joko-project.joko_staging.stg_purchases`
  WHERE status != 'cancelled' AND juno_conversation_id IS NOT NULL
),
conv AS (
  SELECT DATE_TRUNC(DATE(j.started_at), WEEK(MONDAY)) AS week,
    COUNT(DISTINCT j.user_id) AS juno_users,
    COUNT(*) AS shopping_conversations,
    COUNTIF(pc.conversation_id IS NOT NULL) AS converted_conversations
  FROM `joko-project.joko_staging.stg_juno_conversations` j
  LEFT JOIN pc USING (conversation_id)
  WHERE NOT j.is_excluded_from_kpi
    AND j.intent IN ('product_search', 'price_comparison', 'gift_idea', 'deal_hunting')
    AND DATE(j.started_at) BETWEEN '2025-06-16' AND '2026-11-29'
  GROUP BY 1
),
pu AS (
  SELECT DATE_TRUNC(DATE(purchased_at), WEEK(MONDAY)) AS week,
    COUNT(*) AS purchases, COUNTIF(source = 'juno') AS juno_purchases,
    SUM(net_margin_eur) AS net_revenue_eur, SUM(IF(source = 'juno', net_margin_eur, 0)) AS juno_net_revenue_eur
  FROM `joko-project.joko_staging.stg_purchases`
  WHERE NOT is_excluded_from_kpi AND status != 'cancelled'
    AND DATE(purchased_at) BETWEEN '2025-06-16' AND '2026-11-29'
  GROUP BY 1
)
SELECT FORMAT_DATE('%Y-%m-%d', week) AS week,
  juno_users, shopping_conversations, converted_conversations,
  ROUND(100 * converted_conversations / shopping_conversations, 1) AS pct_conversion,
  juno_purchases, purchases,
  ROUND(CAST(net_revenue_eur AS FLOAT64)) AS net_revenue_eur,
  ROUND(CAST(juno_net_revenue_eur AS FLOAT64)) AS juno_net_revenue_eur,
  ROUND(CAST(100 * juno_net_revenue_eur / net_revenue_eur AS FLOAT64), 1) AS pct_net_revenue_juno
FROM conv JOIN pu USING (week)
ORDER BY week;

-- ---------------------------------------------------------------------
-- juno_funnel: Juno shopping conversations by version
-- Shopping conversations before November 2026, by country and Juno version: conversations, those with a click to a merchant, those followed by at least one non-cancelled purchase, and average basket of those purchases (EUR).
-- ---------------------------------------------------------------------
WITH pc AS (
  SELECT juno_conversation_id AS conversation_id, AVG(order_amount_eur) AS basket_eur
  FROM `joko-project.joko_staging.stg_purchases`
  WHERE status != 'cancelled' AND juno_conversation_id IS NOT NULL
  GROUP BY 1
)
SELECT
  u.country,
  IF(j.model_version = 'juno-2.0', 'Juno 2.0', 'Juno 1.x') AS version,
  COUNT(*) AS conversations,
  COUNTIF(j.n_merchant_clicks > 0) AS with_click,
  COUNTIF(pc.conversation_id IS NOT NULL) AS with_purchase,
  ROUND(CAST(AVG(pc.basket_eur) AS FLOAT64), 1) AS avg_basket_eur
FROM `joko-project.joko_staging.stg_juno_conversations` j
JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
LEFT JOIN pc USING (conversation_id)
WHERE NOT j.is_excluded_from_kpi
  AND j.started_at < '2026-11-01'
  AND j.intent IN ('product_search', 'price_comparison', 'gift_idea', 'deal_hunting')
GROUP BY 1, 2
ORDER BY 1, 2;

-- ---------------------------------------------------------------------
-- juno_ab_test: Juno onboarding A/B test
-- Experiment exp_2026_04_juno_onboarding: new users by country and variant, and how many made a first non-cancelled purchase or talked to Juno within 30 days.
-- ---------------------------------------------------------------------
WITH e AS (
  SELECT e.user_id, e.variant, u.country, u.created_at
  FROM `joko-project.joko_staging.stg_experiment_exposures` e
  JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
  WHERE e.experiment_id = 'exp_2026_04_juno_onboarding' AND NOT e.is_excluded_from_kpi
),
first_p AS (
  SELECT user_id, MIN(purchased_at) AS t_p FROM `joko-project.joko_staging.stg_purchases`
  WHERE status != 'cancelled' GROUP BY 1
),
first_j AS (SELECT user_id, MIN(started_at) AS t_j FROM `joko-project.joko_staging.stg_juno_conversations` GROUP BY 1)
SELECT
  e.country, e.variant,
  COUNT(*) AS users,
  COUNTIF(TIMESTAMP_DIFF(t_p, e.created_at, DAY) < 30) AS purchase_30d,
  COUNTIF(TIMESTAMP_DIFF(t_j, e.created_at, DAY) < 30) AS juno_30d
FROM e
LEFT JOIN first_p USING (user_id)
LEFT JOIN first_j USING (user_id)
GROUP BY 1, 2
ORDER BY 1, 2;

-- ---------------------------------------------------------------------
-- juno_retention: Juno and customer stickiness
-- Users who signed up from July 2025 to August 2026, over their first 90 days: activity in days 31–60 and 61–90, repeat purchase and net revenue per user. Observed groups: talked to Juno in the first 14 days or not. Test groups: control and treatment of the onboarding A/B test.
-- ---------------------------------------------------------------------
WITH u AS (
  SELECT user_id, created_at FROM `joko-project.joko_staging.stg_users`
  WHERE NOT is_excluded_from_kpi AND created_at >= '2025-07-01' AND created_at < '2026-09-01'
),
ab AS (
  SELECT user_id, variant FROM `joko-project.joko_staging.stg_experiment_exposures`
  WHERE experiment_id = 'exp_2026_04_juno_onboarding' AND NOT is_excluded_from_kpi
),
j14 AS (
  SELECT DISTINCT j.user_id FROM `joko-project.joko_staging.stg_juno_conversations` j JOIN u USING (user_id)
  WHERE j.started_at < TIMESTAMP_ADD(u.created_at, INTERVAL 14 DAY)
),
s AS (
  SELECT s.user_id,
    LOGICAL_OR(s.started_at >= TIMESTAMP_ADD(u.created_at, INTERVAL 30 DAY) AND s.started_at < TIMESTAMP_ADD(u.created_at, INTERVAL 60 DAY)) AS a2,
    LOGICAL_OR(s.started_at >= TIMESTAMP_ADD(u.created_at, INTERVAL 60 DAY) AND s.started_at < TIMESTAMP_ADD(u.created_at, INTERVAL 90 DAY)) AS a3
  FROM `joko-project.joko_staging.stg_app_sessions` s JOIN u USING (user_id) GROUP BY 1
),
p AS (
  SELECT p.user_id, COUNT(*) AS n, SUM(p.net_margin_eur) AS net
  FROM `joko-project.joko_staging.stg_purchases` p JOIN u USING (user_id)
  WHERE p.status != 'cancelled' AND p.purchased_at < TIMESTAMP_ADD(u.created_at, INTERVAL 90 DAY)
  GROUP BY 1
),
b AS (
  SELECT u.user_id, ab.variant, j14.user_id IS NOT NULL AS juno14,
    IFNULL(s.a2, FALSE) AS a2, IFNULL(s.a3, FALSE) AS a3, IFNULL(p.n, 0) AS n, IFNULL(p.net, 0) AS net
  FROM u LEFT JOIN ab USING (user_id) LEFT JOIN j14 USING (user_id) LEFT JOIN s USING (user_id) LEFT JOIN p USING (user_id)
),
g AS (
  SELECT IF(juno14, 'observed_juno', 'observed_no_juno') AS grp, * FROM b
  UNION ALL SELECT CONCAT('ab_', variant), * FROM b WHERE variant IS NOT NULL
)
SELECT grp AS `group`, COUNT(*) AS users,
  ROUND(100 * COUNTIF(a2) / COUNT(*), 1) AS pct_active_d31_60,
  ROUND(100 * COUNTIF(a3) / COUNT(*), 1) AS pct_active_d61_90,
  ROUND(100 * COUNTIF(n >= 2) / COUNT(*), 1) AS pct_repeat_purchase_90d,
  ROUND(CAST(AVG(net) AS FLOAT64), 2) AS net_revenue_per_user_90d_eur
FROM g GROUP BY 1 ORDER BY 1;

-- ---------------------------------------------------------------------
-- juno_selection: Juno usage and overall engagement
-- Users who signed up between Juno's launch and June 2026, grouped by number of Juno conversations in their first 180 days: average app sessions and purchases, outside and through Juno.
-- ---------------------------------------------------------------------
WITH u AS (
  SELECT user_id, created_at
  FROM `joko-project.joko_staging.stg_users`
  WHERE NOT is_excluded_from_kpi AND created_at BETWEEN '2025-06-16' AND '2026-06-01'
),
j AS (
  SELECT j.user_id, COUNT(*) AS conv
  FROM `joko-project.joko_staging.stg_juno_conversations` j JOIN u USING (user_id)
  WHERE j.started_at < TIMESTAMP_ADD(u.created_at, INTERVAL 180 DAY)
  GROUP BY 1
),
p AS (
  SELECT p.user_id, COUNTIF(p.source != 'juno') AS outside, COUNTIF(p.source = 'juno') AS via
  FROM `joko-project.joko_staging.stg_purchases` p JOIN u USING (user_id)
  WHERE p.status != 'cancelled' AND p.purchased_at < TIMESTAMP_ADD(u.created_at, INTERVAL 180 DAY)
  GROUP BY 1
),
s AS (
  SELECT s.user_id, COUNT(*) AS sessions
  FROM `joko-project.joko_staging.stg_app_sessions` s JOIN u USING (user_id)
  WHERE s.started_at < TIMESTAMP_ADD(u.created_at, INTERVAL 180 DAY)
  GROUP BY 1
),
b AS (
  SELECT
    CASE WHEN j.conv IS NULL THEN 'None' WHEN j.conv = 1 THEN '1' WHEN j.conv <= 3 THEN '2–3' WHEN j.conv <= 7 THEN '4–7' ELSE '8+' END AS bucket,
    CASE WHEN j.conv IS NULL THEN 0 WHEN j.conv = 1 THEN 1 WHEN j.conv <= 3 THEN 2 WHEN j.conv <= 7 THEN 3 ELSE 4 END AS bucket_order,
    IFNULL(s.sessions, 0) AS sessions, IFNULL(p.outside, 0) AS outside, IFNULL(p.via, 0) AS via
  FROM u LEFT JOIN j USING (user_id) LEFT JOIN p USING (user_id) LEFT JOIN s USING (user_id)
)
SELECT bucket, bucket_order, COUNT(*) AS users,
  ROUND(AVG(sessions), 1) AS avg_sessions,
  ROUND(AVG(outside), 2) AS avg_purchases_outside_juno,
  ROUND(AVG(via), 2) AS avg_purchases_via_juno
FROM b GROUP BY 1, 2 ORDER BY 2;

-- ---------------------------------------------------------------------
-- juno_channels: Juno adoption within 90 days by channel and country
-- Users who signed up from January to August 2026: share who talked to Juno within their first 90 days, by acquisition channel and country.
-- ---------------------------------------------------------------------
WITH u AS (
  SELECT user_id, country, acquisition_channel, created_at
  FROM `joko-project.joko_staging.stg_users`
  WHERE NOT is_excluded_from_kpi AND created_at >= '2026-01-01' AND created_at < '2026-09-01'
),
j AS (SELECT user_id, MIN(started_at) AS t_j FROM `joko-project.joko_staging.stg_juno_conversations` GROUP BY 1)
SELECT
  CASE acquisition_channel
    WHEN 'organic' THEN 'Organic' WHEN 'referral' THEN 'Referral' WHEN 'paid_search' THEN 'Paid search'
    WHEN 'apple_search_ads' THEN 'Apple Search Ads' WHEN 'paid_social' THEN 'Paid social' WHEN 'influencer' THEN 'Influencers'
    ELSE acquisition_channel END AS channel,
  country,
  COUNT(*) AS users,
  COUNTIF(TIMESTAMP_DIFF(t_j, created_at, DAY) < 90) AS adopters_90d,
  ROUND(100 * COUNTIF(TIMESTAMP_DIFF(t_j, created_at, DAY) < 90) / COUNT(*), 1) AS pct_adoption_90d
FROM u LEFT JOIN j USING (user_id)
GROUP BY 1, 2
ORDER BY 1, 2;

-- ---------------------------------------------------------------------
-- revenue_by_channel: Purchase value by channel (2026)
-- Validated purchases of 2026, by purchase channel: number, average basket and average net revenue per purchase (EUR).
-- ---------------------------------------------------------------------
SELECT
  CASE source
    WHEN 'app_webview' THEN 'In-app browser' WHEN 'extension' THEN 'Browser extension'
    WHEN 'juno' THEN 'Juno' WHEN 'card_linked' THEN 'Linked card' WHEN 'web' THEN 'Web app'
    WHEN 'price_alert' THEN 'Price alert' WHEN 'missing_claim' THEN 'Missing cashback claim' ELSE source END AS channel,
  COUNT(*) AS validated_purchases,
  ROUND(CAST(AVG(order_amount_eur) AS FLOAT64), 1) AS avg_basket_eur,
  ROUND(CAST(AVG(net_margin_eur) AS FLOAT64), 2) AS avg_net_revenue_per_purchase_eur
FROM `joko-project.joko_staging.stg_purchases`
WHERE NOT is_excluded_from_kpi AND status = 'validated' AND purchased_at >= '2026-01-01'
GROUP BY 1
ORDER BY validated_purchases DESC;
