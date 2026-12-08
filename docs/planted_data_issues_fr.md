# Corrigé : ce que contient vraiment le dataset

> Spoilers. Les ordres de grandeur sont ceux qu'on obtient avec la graine fournie.

## 1. Problèmes de pipeline non documentés (à trouver vous-même)

Ce sont les défauts qu'on rencontre vraiment dans une entreprise structurée : rien d'absurde, seulement des effets de bord d'intégrations.

**a) Doublons de postbacks PartnerWave après la migration vers l'API v3**
- Entre le 04/05 et le 20/05/2026, environ 70 achats apparaissent deux fois : deux `purchase_id` différents, mais le **même `network_order_ref`**, reçus à quelques minutes d'écart.
- Le changelog mentionne la migration (04/05) puis un « correctif d'ingestion » (21/05), sans dire que les lignes historiques n'ont pas été nettoyées.
- *Cause* : l'ingestion déduplique sur l'identifiant technique au lieu de la clé métier.
- *À faire* : dédupliquer sur `(network_id, network_order_ref)` en gardant le premier `reported_at`. L'impact est faible en montant, mais le bon réflexe est de toujours vérifier l'unicité de la clé métier.

**b) Horodatages ClickBridge en heure de New York avant le 15/09/2025**
- Avant l'intégration v2, `purchased_at` contenait l'heure locale de New York, stockée comme si c'était de l'UTC. Les achats ClickBridge sont donc décalés de −5 h.
- *Indices* :
  - environ 110 achats datés **avant l'inscription** de l'utilisateur, tous ClickBridge ;
  - quelques achats via l'extension datés avant son installation ;
  - un pic horaire des achats US ClickBridge vers 19 h « UTC » avant la v2, contre environ 1 h UTC après (ce qui correspond à 20 h à New York) ;
  - le changelog du 15/09/2025, qui indique que les horodatages sont « désormais normalisés en UTC ».
- *À faire* : ajouter 5 h à `purchased_at` pour `network_id = 'NET04'` et `purchased_at < '2025-09-15'`, et documenter la correction.

**c) Le piège de la SCD2**
- Joindre `fct_purchases` à `dim_merchants` sur `merchant_id` seul fait passer de ~224 k à ~276 k lignes, à cause de Hublo Market, Brume et des deux marchands migrés.
- *À faire* : faire une jointure temporelle sur la période de validité de chaque version.

**d) Petits effets de bord à mentionner sans dramatiser**
- Une conversation Juno avec feedback datée du 31/08 au soir en UTC, alors qu'il était déjà le 01/09 en heure de Paris : effet de fuseau horaire.
- Les commissions sont en USD pour les marchands FR passés par ClickBridge (≈ 30 k lignes où `commission_currency ≠ order_currency`).

## 2. Événements métier (visibles dans les données)

| Date | Événement | Ce qu'on observe |
|---|---|---|
| 03/03/2025 | Lancement US | Montée progressive, ≈ 36 % des achats en 2026. Mix plus orienté paid social, CAC environ 1,9 fois plus élevé (en USD). |
| 16/06/2025 | Juno 1.0 | Adoption progressive. Conversion vers un achat ≈ 16 % des conversations. |
| 10/03/2026 | Juno 2.0 | Clics vers un marchand +20 % (≈ 33 % → 39 %), conversion ≈ 16 % → 24 %, plus de pouces levés. |
| 01/11/2025 → | Voltik Digital | Le taux d'annulation passe de ≈ 8 % à ≈ 27 % (surtout `order_returned`), **sans mention dans le changelog**. C'est à remonter à l'équipe Partenariats (changement de politique de retour ?). |
| 01/01/2026 | Renégociation Hublo Market | Commission divisée par 1,6. Le cashback utilisateur baisse aussi, et le volume suit (≈ −30 % à saisonnalité égale). Le revenu de ce marchand chute nettement. |
| 10–12/02/2026 | Panne PartnerWave | `reported_at` à zéro pendant 3 jours, puis un pic le 16/02 (rattrapage). `purchased_at` reste normal. Les tickets `missing_cashback` passent de ≈ 30 à ≈ 54 en février, résolus par `resolved_by_backfill`. **C'est un problème de remontée, pas une baisse de la demande.** |
| 14–20/07/2026 | Abus du parrainage | 3 comptes parrains créés en juin, 152 filleuls Android FR en une semaine, un achat de 20, 25 ou 30 € chez Kado Express, des domaines e-mail jetables (`yopmail.com`, `proton.me`). Primes accordées sous l'ancienne règle (versement dès le signalement), puis révoquées le 29/07. Mais ≈ 800 € avaient déjà été retirés par les parrains, souvent quelques heures après. Nouvelle règle de versement le 05/08. |
| Black Friday | Saisonnalité | Pic d'environ ×3 le jour J. Décembre fort, creux à Noël, soldes FR et Prime Day US. |
| 14 offres boostées | Promotion | Volume nettement plus élevé pendant 14 jours, mais marge unitaire réduite. Il faut faire l'analyse du ROI promotionnel. |

## 3. Expériences

- **`exp_2025_10_cashback_display`** : aucun effet réel (≈ 22,6 % contre 22,5 % d'achat à 7 jours). La décision `not_shipped` est cohérente. Elle sert de contrôle pour vérifier que votre méthode ne fabrique pas de faux positifs.
- **`exp_2026_04_juno_onboarding`** : effet réel modeste, d'environ **+3,5 points** sur le premier achat à 30 jours (≈ 45 % → 49 %), avec z ≈ 2 et p ≈ 0,04 pour ≈ 1 650 utilisateurs par bras. Une bonne réponse :
  - calcule l'intervalle de confiance et rappelle que l'effet est proche du seuil ;
  - vérifie l'équilibre des groupes (pas de SRM) et les métriques garde-fous (rétention, revenu) ;
  - explique le mécanisme (plus d'adoption de Juno chez le groupe test) ;
  - recommande de déployer, en monitorant, ou de prolonger le test si le coût d'une erreur est élevé.

## 4. Structure de fond

- **Rétention par canal** : referral ≈ organic > apple_search_ads ≈ paid_search > paid_social ≈ influencer, avec davantage d'utilisateurs « dormants » via paid social et influence.
- **Extension et carte liée** : corrélées à une rétention et une fréquence d'achat bien plus élevées. Mais c'est en partie de la **sélection** (moins d'installations chez les plus de 55 ans, installation postérieure à l'inscription). Il ne faut pas conclure à un effet causal sans précaution.
- **Annulations par catégorie** : fashion ≈ 17 % > travel ≈ sports ≈ 11 % > … > groceries, food_delivery et gift_cards ≈ 2 à 3 %.
- **Délais de validation** : de 15 à 35 jours pour la livraison de repas, jusqu'à 150 jours pour le voyage. AffiliNet remonte aussi plus lentement (latence de postback environ ×3).
- **Retours partiels** (≈ 3,5 % des validations en fashion, electronics, home et sports) et **clawbacks** (≈ 0,6 %) : on les voit dans l'historique des statuts. Un revenu calculé sur le premier montant reçu est donc surestimé.
- **Marketing** : `installs_attributed` couvre environ 72 % des inscrits payants (95 % sur Apple Search Ads). Un CAC calculé sur les installations attribuées est donc surévalué. Il faut expliquer le choix du dénominateur.
