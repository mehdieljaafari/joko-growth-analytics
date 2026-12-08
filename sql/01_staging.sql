-- =====================================================================
-- Joko — couche de staging (nettoyage basique)
-- Dataset source : joko (tables brutes, jamais modifiées)
-- Dataset cible  : joko_staging (vues, recalculées à chaque requête)
--
-- Décisions de nettoyage :
--  1. Doublons de postbacks : on garde le 1er reçu par (network_id, network_order_ref)
--  2. ClickBridge : purchased_at + 5 h avant le 2025-09-15 (heure de New York envoyée comme UTC)
--  3. Achats encore antérieurs à l'inscription après correction : exclus
--  4. Comptes internes et bannis : conservés mais signalés (is_excluded_from_kpi) ;
--     exclus des KPI produit et croissance, visibles pour la finance
--  5. Conversion EUR : taux BCE du jour de l'événement, dernier taux connu les jours non cotés
--  6. Marchands SCD2 : jointure sur la période de validité
--  7. Comptes supprimés (RGPD), under_review, sessions sans durée : conservés tels quels
-- =====================================================================

CREATE SCHEMA IF NOT EXISTS `joko-project.joko_staging`
OPTIONS (location = 'EU', description = 'Vues de nettoyage (staging) au-dessus des tables brutes du dataset joko');

-- Calendrier de change quotidien
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_fx_daily`
OPTIONS (description = '1 ligne par jour. eur_usd = 1 EUR en USD ; dernier taux BCE disponible reporté les jours sans cotation') AS
WITH cal AS (SELECT d FROM UNNEST(GENERATE_DATE_ARRAY('2023-12-22', '2026-12-31')) AS d)
SELECT
  cal.d AS rate_date,
  LAST_VALUE(f.rate IGNORE NULLS) OVER (ORDER BY cal.d ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS eur_usd,
  f.rate IS NULL AS is_carried_forward
FROM cal
LEFT JOIN `joko-project.joko.dim_fx_rates` f ON f.rate_date = cal.d;

-- Utilisateurs + flags d'exclusion
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_users`
OPTIONS (description = 'dim_users + flags. is_excluded_from_kpi = compte interne OU banni') AS
SELECT
  *,
  risk_status = 'banned' AS is_banned_user,
  (is_internal OR risk_status = 'banned') AS is_excluded_from_kpi
FROM `joko-project.joko.dim_users`;

-- Marchands (SCD2)
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_merchants`
OPTIONS (description = 'dim_merchants SCD2. Joindre sur merchant_id ET valid_from <= ts < valid_until') AS
SELECT *, COALESCE(valid_to, TIMESTAMP '9999-12-31 23:59:59') AS valid_until
FROM `joko-project.joko.dim_merchants`;

-- Achats nettoyés
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_purchases`
OPTIONS (description = 'Achats dédoublonnés sur (network_id, network_order_ref), horodatages ClickBridge corrigés (+5 h avant 2025-09-15), achats encore antérieurs à l inscription exclus, attributs marchand à date, montants en EUR au taux du jour de l achat, flags utilisateur') AS
WITH dedup AS (
  SELECT
    *,
    ROW_NUMBER() OVER (PARTITION BY network_id, network_order_ref ORDER BY reported_at, purchase_id) AS rn,
    COUNT(*) OVER (PARTITION BY network_id, network_order_ref) AS n_postbacks_received
  FROM `joko-project.joko.fct_purchases`
),
fixed AS (
  SELECT
    * EXCEPT (rn, purchased_at),
    purchased_at AS purchased_at_raw,
    IF(network_id = 'NET04' AND purchased_at < TIMESTAMP '2025-09-15',
       TIMESTAMP_ADD(purchased_at, INTERVAL 5 HOUR), purchased_at) AS purchased_at,
    (network_id = 'NET04' AND purchased_at < TIMESTAMP '2025-09-15') AS flag_clickbridge_tz_fixed
  FROM dedup
  WHERE rn = 1
)
SELECT
  p.*,
  m.merchant_sk,
  m.merchant_name,
  m.category AS merchant_category,
  u.country AS user_country,
  u.is_internal AS is_internal_user,
  u.is_banned_user,
  u.is_excluded_from_kpi,
  fx.eur_usd AS fx_eur_usd,
  ROUND(CAST(IF(p.order_currency = 'USD', p.order_amount / fx.eur_usd, p.order_amount) AS NUMERIC), 2) AS order_amount_eur,
  ROUND(CAST(IF(p.commission_currency = 'USD', p.commission_amount / fx.eur_usd, p.commission_amount) AS NUMERIC), 2) AS commission_amount_eur,
  ROUND(CAST(IF(p.cashback_currency = 'USD', p.cashback_amount / fx.eur_usd, p.cashback_amount) AS NUMERIC), 2) AS cashback_amount_eur,
  ROUND(CAST(IF(p.order_currency = 'USD', p.coupon_discount_amount / fx.eur_usd, p.coupon_discount_amount) AS NUMERIC), 2) AS coupon_discount_amount_eur,
  ROUND(CAST(IF(p.commission_currency = 'USD', p.commission_amount / fx.eur_usd, p.commission_amount)
           - IF(p.cashback_currency = 'USD', p.cashback_amount / fx.eur_usd, p.cashback_amount) AS NUMERIC), 2) AS net_margin_eur
FROM fixed p
JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
LEFT JOIN `joko-project.joko_staging.stg_merchants` m
  ON m.merchant_id = p.merchant_id AND p.purchased_at >= m.valid_from AND p.purchased_at < m.valid_until
LEFT JOIN `joko-project.joko_staging.stg_fx_daily` fx ON fx.rate_date = DATE(p.purchased_at)
WHERE p.purchased_at >= u.created_at;

-- Historique des statuts, limité aux achats conservés
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_purchase_status_history`
OPTIONS (description = 'Historique des statuts, limité aux achats conservés dans stg_purchases') AS
SELECT h.*
FROM `joko-project.joko.fct_purchase_status_history` h
JOIN (SELECT purchase_id FROM `joko-project.joko_staging.stg_purchases`) k USING (purchase_id);

-- Retraits
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_payouts`
OPTIONS (description = 'Retraits + montants EUR (taux du jour de la demande) + flags utilisateur') AS
SELECT
  p.*,
  ROUND(CAST(IF(p.currency = 'USD', p.amount / fx.eur_usd, p.amount) AS NUMERIC), 2) AS amount_eur,
  ROUND(CAST(IF(p.currency = 'USD', p.gift_card_bonus_amount / fx.eur_usd, p.gift_card_bonus_amount) AS NUMERIC), 2) AS gift_card_bonus_amount_eur,
  u.is_internal AS is_internal_user, u.is_banned_user, u.is_excluded_from_kpi
FROM `joko-project.joko.fct_payouts` p
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
LEFT JOIN `joko-project.joko_staging.stg_fx_daily` fx ON fx.rate_date = DATE(p.requested_at);

-- Parrainages
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_referrals`
OPTIONS (description = 'Parrainages + prime en EUR + flags parrain / filleul') AS
SELECT
  r.*,
  ROUND(CAST(IF(r.reward_currency = 'USD', r.reward_amount / fx.eur_usd, r.reward_amount) AS NUMERIC), 2) AS reward_amount_eur,
  ur.is_banned_user AS is_referrer_banned,
  ue.is_banned_user AS is_referee_banned,
  (ur.is_excluded_from_kpi OR ue.is_excluded_from_kpi) AS is_excluded_from_kpi
FROM `joko-project.joko.fct_referrals` r
LEFT JOIN `joko-project.joko_staging.stg_users` ur ON ur.user_id = r.referrer_user_id
LEFT JOIN `joko-project.joko_staging.stg_users` ue ON ue.user_id = r.referee_user_id
LEFT JOIN `joko-project.joko_staging.stg_fx_daily` fx ON fx.rate_date = DATE(COALESCE(r.qualified_at, r.referee_created_at));

-- Marketing
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_marketing_spend`
OPTIONS (description = 'Dépenses marketing + montant EUR au taux du jour') AS
SELECT
  s.*,
  ROUND(CAST(IF(s.currency = 'USD', s.spend / fx.eur_usd, s.spend) AS NUMERIC), 2) AS spend_eur
FROM `joko-project.joko.fct_marketing_spend` s
LEFT JOIN `joko-project.joko_staging.stg_fx_daily` fx ON fx.rate_date = s.date;

-- Tables comportementales : ajout des flags utilisateur
CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_app_sessions` AS
SELECT s.*, u.is_internal AS is_internal_user, u.is_banned_user, u.is_excluded_from_kpi
FROM `joko-project.joko.fct_app_sessions` s
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id);

CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_juno_conversations` AS
SELECT j.*, u.is_internal AS is_internal_user, u.is_banned_user, u.is_excluded_from_kpi
FROM `joko-project.joko.fct_juno_conversations` j
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id);

CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_price_alerts` AS
SELECT
  a.*,
  ROUND(CAST(IF(a.currency = 'USD', a.price_at_creation / fx.eur_usd, a.price_at_creation) AS NUMERIC), 2) AS price_at_creation_eur,
  ROUND(CAST(IF(a.currency = 'USD', a.target_price / fx.eur_usd, a.target_price) AS NUMERIC), 2) AS target_price_eur,
  u.is_internal AS is_internal_user, u.is_banned_user, u.is_excluded_from_kpi
FROM `joko-project.joko.fct_price_alerts` a
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id)
LEFT JOIN `joko-project.joko_staging.stg_fx_daily` fx ON fx.rate_date = DATE(a.created_at);

CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_experiment_exposures` AS
SELECT e.*, u.is_internal AS is_internal_user, u.is_banned_user, u.is_excluded_from_kpi
FROM `joko-project.joko.fct_experiment_exposures` e
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id);

CREATE OR REPLACE VIEW `joko-project.joko_staging.stg_support_tickets`
OPTIONS (description = 'Tickets + flags ; user_id vide = compte supprimé (RGPD), flags à FALSE') AS
SELECT
  t.*,
  IFNULL(u.is_internal, FALSE) AS is_internal_user,
  IFNULL(u.is_banned_user, FALSE) AS is_banned_user,
  IFNULL(u.is_excluded_from_kpi, FALSE) AS is_excluded_from_kpi
FROM `joko-project.joko.fct_support_tickets` t
LEFT JOIN `joko-project.joko_staging.stg_users` u USING (user_id);
