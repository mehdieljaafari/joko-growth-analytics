# Joko — export de l'entrepôt analytique (dataset simulé, v2)

> **Données 100 % fictives.** Ce dataset imite un export de l'entrepôt de données d'une app de shopping avec cashback et assistant IA (type Joko), tel qu'un·e data analyst le recevrait à son arrivée. Les marchands, utilisateurs, montants et événements sont inventés par `generate.py` (graine fixe, résultats reproductibles). Aucun chiffre ne reflète l'activité réelle de Joko.

Ce README est écrit comme la documentation que l'équipe data fournirait : conventions, schéma et limites connues. Elle est fiable, mais, comme toute documentation, elle n'est pas forcément exhaustive.

## Le produit en bref

- **Cashback** : quand un utilisateur achète chez un marchand partenaire, un **réseau d'affiliation** remonte la vente (un « postback ») et verse une **commission**. L'app en reverse une partie à l'utilisateur sous forme de **cashback**. La marge nette est la différence entre les deux.
- **Cycle de vie d'un achat** : `pending` quand il est signalé, puis `validated` ou `cancelled` quand le marchand le confirme, 15 à 150 jours plus tard. Un retour partiel réduit la commission. Plus rarement, un marchand annule un achat déjà validé (clawback).
- **Canaux d'achat** (`source`) : navigateur intégré à l'app (`app_webview`), extension navigateur (`extension`, qui teste aussi les codes promo), app web (`web`), assistant **Juno** (`juno`), **alertes prix** (`price_alert`), **carte bancaire liée** (`card_linked`, FR uniquement), et `missing_claim` (achat non tracké, ajouté après une réclamation au service client).
- **Retraits** dès 10 € ou 10 $ de solde : virement, PayPal ou carte cadeau (avec un bonus de 10 % payé par l'entreprise).
- **Parrainage** : prime de 5 € ou 5 $ au parrain (règle de versement modifiée le 05/08/2026, voir le changelog).
- **Marchés** : France depuis l'origine, États-Unis depuis le 03/03/2025.

La chronologie produit (lancements, incidents, changements de partenariats) se trouve dans **`ref_changelog`**. Lisez-la en premier.

## Conventions

- **Fuseau horaire** : tous les horodatages (`*_at`) sont en **UTC**.
- **Date d'extraction** : `2026-12-01 06:00:00 UTC`. L'historique couvre le 01/01/2024 au 30/11/2026.
- **Identifiants** : opaques et préfixés (`usr_`, `pur_`, `ses_`, `cnv_`, `alt_`, `pay_`, `ref_`, `tkt_`). Les marchands utilisent `mer_XXXX`.
- **Devises** : chaque montant a sa colonne de devise. Les utilisateurs FR paient en EUR, les US en USD. Une commission est exprimée dans la devise de reporting du réseau, qui peut différer de celle de la commande.
- `dim_*` : dimensions (référentiels). `fct_*` : faits (événements ou transactions). `ref_*` : référence documentaire.

## Tables

| Table | Lignes | Grain |
|---|---:|---|
| `dim_users` | 60 200 | 1 utilisateur |
| `dim_merchants` | 115 | 1 version d'un marchand (**SCD type 2**) |
| `dim_affiliate_networks` | 4 | 1 réseau d'affiliation |
| `dim_merchant_offers` | 14 | 1 offre de cashback boosté (période de 14 jours) |
| `dim_experiments` | 2 | 1 test A/B |
| `dim_fx_rates` | 751 | 1 jour ouvré (taux BCE) |
| `fct_purchases` | ~224 600 | 1 achat signalé, avec son **état actuel** |
| `fct_purchase_status_history` | ~424 000 | 1 changement de statut ou de montant d'un achat |
| `fct_payouts` | ~24 500 | 1 demande de retrait |
| `fct_referrals` | 11 199 | 1 filleul |
| `fct_app_sessions` | ~891 000 | 1 session (app mobile ou web) |
| `fct_juno_conversations` | ~82 000 | 1 conversation avec Juno |
| `fct_price_alerts` | ~18 500 | 1 alerte prix |
| `fct_support_tickets` | ~2 900 | 1 ticket au service client |
| `fct_marketing_spend` | 10 275 | 1 jour × campagne (une facture mensuelle pour l'influence) |
| `fct_experiment_exposures` | ~6 450 | 1 utilisateur exposé à un test |
| `ref_changelog` | 21 | 1 événement produit, data ou partenariat |

Les données sont fournies en CSV et dans `joko_warehouse.sqlite`, qui contient toutes les tables.

## Dictionnaire de données

### `dim_users`
| Colonne | Description |
|---|---|
| `user_id` | PK |
| `created_at` | Inscription |
| `country` | `FR` / `US` |
| `signup_platform` | `ios`, `android`, `web` (web depuis le 01/10/2025) |
| `acquisition_channel` | `organic`, `referral`, `paid_social`, `paid_search`, `apple_search_ads`, `influencer` |
| `acquisition_campaign` | Campagne d'attribution, renseignée pour les canaux payants trackés |
| `referrer_user_id` | Parrain (FK → `dim_users`) |
| `birth_year`, `gender` | Déclaratifs, facultatifs |
| `email_domain` | Domaine de l'e-mail (l'e-mail complet n'est pas exporté) |
| `extension_first_installed_at` | Première installation de l'extension |
| `card_linked_at` | Première carte bancaire liée (FR) |
| `is_internal` | **Compte d'un salarié ou compte QA. À exclure des analyses.** |
| `risk_status`, `risk_status_updated_at` | `ok`, `under_review`, `banned` (décision de l'équipe Risque) |
| `is_deleted`, `deleted_at` | Compte supprimé à la demande de l'utilisateur (RGPD), voir les limites connues |

### `dim_merchants` (SCD type 2)
`merchant_sk` (clé technique de version), `merchant_id` (identifiant stable), `merchant_name`, `category`, `countries` (`FR`, `US`, `FR,US`), `network_id`, `commission_rate`, `user_cashback_rate`, `card_linked_eligible`, `valid_from`, `valid_to` (vide pour la version courante), `is_current`.
> Pour retrouver les attributs en vigueur au moment d'un achat, joignez sur `merchant_id` **et** sur `valid_from <= purchased_at < valid_to`. Une jointure sur `merchant_id` seul duplique les achats des marchands qui ont plusieurs versions.

### `dim_affiliate_networks`
`network_id`, `network_name`, `reporting_currency` (`EUR`, `USD`, ou `ORDER` = devise de la commande), `headquarters`.

### `dim_merchant_offers`
`offer_id`, `merchant_id`, `starts_at`, `ends_at`, `boosted_cashback_rate`, `offer_label`.

### `fct_purchases`
| Colonne | Description |
|---|---|
| `purchase_id` | PK technique attribuée à l'ingestion |
| `network_id`, `network_order_ref` | Réseau et référence de commande côté réseau |
| `merchant_id`, `user_id` | FK |
| `source` | Canal d'achat (voir plus haut) |
| `purchased_at` | Date de la commande, telle que transmise par le réseau |
| `reported_at` | Date de réception du postback |
| `order_amount`, `order_currency` | Panier |
| `commission_amount`, `commission_currency` | Commission **actuelle**, nette des retours partiels, 0 si annulé |
| `cashback_amount`, `cashback_currency`, `cashback_rate_applied` | Cashback **actuel** de l'utilisateur et taux appliqué |
| `offer_id` | Offre boostée appliquée, le cas échéant |
| `status`, `status_updated_at` | État actuel |
| `coupon_codes_tested`, `coupon_discount_amount` | Codes promo testés par l'extension et réduction obtenue (devise de la commande) |
| `juno_conversation_id`, `price_alert_id` | Origine de l'achat, le cas échéant |

### `fct_purchase_status_history`
`event_id`, `purchase_id`, `status`, `commission_amount`, `cashback_amount`, `changed_at`, `reason` (`reported_by_network`, `missing_claim_accepted`, `confirmed_by_merchant`, `partial_return`, `order_returned`, `order_cancelled`, `not_eligible`, `duplicate_order`, `merchant_clawback`, `fraud`). Les montants sont ceux qui s'appliquent **après** l'événement.

### `fct_payouts`
`payout_id`, `user_id`, `requested_at`, `amount`, `currency`, `method`, `status` (`paid`, `processing`, `failed`), `paid_at`, `failure_reason`, `gift_card_bonus_amount`. Un retrait en échec est redemandé quelques jours plus tard (nouvelle ligne).

### `fct_referrals`
`referral_id`, `referrer_user_id`, `referee_user_id`, `referee_created_at`, `qualified_at` (date de versement de la prime), `reward_amount`, `reward_currency`, `reward_status` (`pending`, `granted`, `not_qualified`, `revoked`), `revoked_at`.

### `fct_app_sessions`
`session_id`, `user_id`, `started_at`, `platform`, `app_version` (vide sur le web), `duration_sec`, `screens_viewed`, `opened_juno`.

### `fct_juno_conversations`
`conversation_id`, `user_id`, `started_at`, `platform`, `model_version` (`juno-1.0`, `juno-1.1`, `juno-2.0`), `intent`, `n_user_messages`, `n_products_shown`, `n_merchant_clicks`, `user_feedback` (`thumbs_up`, `thumbs_down` ou vide).

### `fct_price_alerts`
`alert_id`, `user_id`, `created_at`, `product_category`, `currency`, `price_at_creation`, `target_price`, `status` (`active`, `triggered`, `expired`, `deleted_by_user`), `triggered_at`, `closed_at`.

### `fct_support_tickets`
`ticket_id`, `user_id`, `created_at`, `topic` (`missing_cashback`, `payout_issue`, `account_access`, `how_it_works`, `juno_feedback`, `other`), `merchant_id`, `resolution` (`claim_accepted`, `claim_rejected`, `resolved_by_backfill`, `info_provided`, ou vide si le ticket est ouvert), `resolved_at`, `csat_score` (1 à 5, enquête facultative).

### `fct_marketing_spend`
`date`, `platform_source` (`meta_ads`, `tiktok_ads`, `google_ads`, `apple_search_ads`, `influence_invoices`), `channel`, `campaign_name`, `country`, `currency`, `spend`, `impressions`, `clicks`, `installs_attributed` (installations attribuées par l'outil de mesure mobile, ou MMP).

### `dim_experiments` / `fct_experiment_exposures`
Description des tests (hypothèse, population, métrique principale, dates, décision), puis `experiment_id`, `user_id`, `variant`, `first_exposed_at`, `platform`.

### `dim_fx_rates`
`rate_date`, `base_currency` (EUR), `quote_currency` (USD), `rate` (1 EUR = x USD), `source`.

## Limites connues (documentées par l'équipe data)

1. **Données tardives** : un réseau peut envoyer un postback plusieurs heures ou plusieurs jours après l'achat. Les derniers jours avant l'extraction sont donc incomplets. Pour suivre des volumes, raisonnez sur `purchased_at` en ignorant les jours trop récents, ou sur `reported_at`.
2. **Achats en attente** : environ 11 % des achats sont encore `pending`, et presque tous ceux de novembre. Ne les comptez pas comme du revenu acquis.
3. **Comptes internes** : les comptes de salariés et de QA sont signalés par `is_internal = TRUE`. Les comptes QA font de petits achats de vérification chez les partenaires, presque toujours annulés ensuite. Excluez-les de toute métrique business.
4. **Suppressions RGPD** : quand un compte est supprimé, les champs personnels (`birth_year`, `gender`, `email_domain`) sont vidés et les données comportementales sont purgées (sessions, conversations Juno, alertes, expositions aux tests). Les données transactionnelles (achats, retraits, parrainages) sont conservées pour raisons comptables. Le `user_id` des tickets de service client est vidé.
5. **Devises** : `dim_fx_rates` ne contient que les jours ouvrés de la BCE. Pour un week-end ou un jour férié, utilisez le dernier taux disponible.
6. **SDK Android** : avant l'app 4.2 (janvier 2025), Android n'envoyait pas `duration_sec`.
7. **Feedback Juno** : disponible depuis le 01/09/2025. Avant cette date, `user_feedback` est toujours vide.
8. **Marketing** : `installs_attributed` vient de l'outil d'attribution mobile. Il est inférieur au nombre d'inscrits par canal (consentement iOS, attribution partielle). L'influence est facturée au mois (une ligne au 1er du mois), sans impressions ni installations.
9. **Fuseaux horaires** : pour analyser des comportements par heure ou par jour, convertissez en heure locale (FR : UTC+1/+2, US : principalement UTC−5/−4).

## Charger le dataset dans BigQuery

Le dossier `bigquery/` contient un schéma explicite par table (`schemas/*.json`) et deux scripts qui créent le dataset et chargent toutes les tables en une seule commande.

1. Installez le [Google Cloud SDK](https://cloud.google.com/sdk/docs/install), puis connectez-vous : `gcloud auth login`.
2. Lancez, depuis la racine du projet :
   - Windows : `powershell -ExecutionPolicy Bypass -File .\bigquery\load_to_bigquery.ps1 -ProjectId <votre-projet>`
   - macOS / Linux : `bash bigquery/load_to_bigquery.sh <votre-projet>`

Paramètres facultatifs : le nom du dataset (`joko` par défaut) et la région (`EU` par défaut). Relancer le script remplace les tables.

## Pistes d'analyse

Ce sont le type de questions que poseraient les équipes de Joko.

- **Pilotage** : quels KPI suivre chaque semaine (GMV, revenu net, revenu validé, utilisateurs actifs, taux d'activation) ? Construisez le tableau de bord de la direction.
- **Croissance US** : le lancement est-il réussi ? Comparez cohortes, CAC, payback et mix des canaux d'achat entre FR et US.
- **Acquisition** : quel CAC et quelle LTV par canal ? Où faut-il réallouer le budget ?
- **Rétention** : quels comportements des 7 premiers jours prédisent la rétention à 90 jours (extension, carte liée, Juno, alertes) ? Attention à la corrélation et au biais de sélection.
- **Juno** : quelle adoption, quelle conversion par intention, quel effet de Juno 2.0 ? Juno crée-t-il des achats en plus, ou en capte-t-il qui auraient eu lieu de toute façon ?
- **Expérimentation** : analysez les deux tests A/B et recommandez une décision pour `exp_2026_04_juno_onboarding`.
- **Finance** : prévoyez le revenu « validé » des achats `pending`, à partir des taux et délais de validation par catégorie et par réseau.
- **Partenariats** : quels marchands et réseaux sont les plus rentables ? Quels sont les plus problématiques (annulations, délais, incidents) ? Quel a été l'impact de la renégociation Hublo Market ?
- **Qualité et fiabilité** : auditez le pipeline d'achats. Trouvez-vous des problèmes que la documentation ne mentionne pas ?
- **Risque** : quel a été le coût de l'abus du parrainage ? Quels signaux auraient permis de le détecter plus tôt ?

Le corrigé est dans `SOLUTIONS.md`. À n'ouvrir qu'après vos analyses.
