# Growth analytics for a cashback app: a Data Analyst case study

> **Portfolio project on simulated data.** The company, product names and figures are modelled on a public Data Analyst job offer at Joko, a French cashback and shopping-assistant app. No real Joko data was used, and this project is not produced by or affiliated with Joko.

**Brief:** I play the data analyst asked by leadership for a clear growth report with the key KPIs. The report answers two questions:

1. **What does Juno, the AI shopping assistant, bring in revenue and customer stickiness?**
2. **How is net revenue growing quarter by quarter, and which periods of the year drive extreme weeks?**

| Summary | Juno | Net revenue |
|---|---|---|
| ![Summary page](docs/img/summary.png) | ![Juno page](docs/img/juno.png) | ![Net revenue page](docs/img/revenue.png) |

Full report: [`report/growth_report.pdf`](report/growth_report.pdf). An interactive version is in [`report/growth_report.html`](report/growth_report.html): open the file in a browser for tabs, tooltips and period highlighting.

## Key findings (data to 29 November 2026)

- **Growth is still above 2× a year.** Net revenue (commissions minus cashback) reached €79.0k in Q3 2026 (+130% on Q3 2025) and €290.5k over the last 12 months (+145%). Every 2026 quarter is more than double its 2025 equivalent, though growth slows as the base grows.
- **Seasonality is strong and predictable.** With growth removed, Q4 is the strongest quarter (index 109) and Q2 the weakest (94). Black Friday week runs +74% above a normal week (+107% in 2025), Christmas about +70%. Mid-August in France and the last week of December are the troughs.
- **Juno is now a real revenue channel.** It brought 11.5% of net revenue in November 2026 (4.1% a year earlier) and €32.7k over 12 months. Juno 2.0 (March 2026) lifted the share of shopping conversations ending in a purchase from 17% to 25%. A validated purchase made through Juno earns as much as one made in the app.
- **Juno does not yet create loyalty.** Early Juno users make a repeat purchase twice as often (60% vs 33%). But the randomised onboarding test shows no effect on retention or repeat purchase, and only a +2.7-point lift in first purchases, which is not significant. Engaged members choose Juno; Juno does not make members stay.

## What the project covers

| Step | What I did | Where |
|---|---|---|
| Data | A reproducible generator for a realistic analytics warehouse: 17 tables, three years, France and the US. It includes the errors a well-run company still has: duplicate affiliate postbacks, a time-zone bug at one affiliate network, late-arriving data, GDPR deletions, flagged internal accounts. | `data_generation/`, `docs/` |
| Loading | Load scripts that push all CSVs into BigQuery with explicit schemas (PowerShell and bash). | `bigquery/` |
| Cleaning | A staging layer of BigQuery views, with each cleaning decision documented. | `sql/01_staging.sql` |
| Analysis | One SQL query per dataset behind each dashboard. | `sql/02_*.sql`, `sql/03_*.sql` |
| Calculations | Like-for-like year-over-year growth, key-period uplift, seasonal index and A/B test confidence intervals. | `dashboards/*.js` |
| Reporting | A 3-page report: conclusions first, then one dashboard per page. | `report/` |

### Methods worth a look

- **Cleaning decisions.** For duplicate postbacks, I keep the first one received. Purchase times from ClickBridge (the affiliate network with the time-zone bug) are corrected by +5 h. Banned and internal accounts are kept but flagged, so they are excluded from product KPIs and still visible for finance. Amounts are converted at the ECB rate of the purchase date. Cancelled purchases are excluded from every KPI.
- **Like-for-like growth.** Each quarter is compared with the same quarter of earlier years, and an unfinished quarter with the same months a year earlier. Q4 2026 (October to November) is compared with October to November 2025.
- **Seasonality with growth removed.** This is a classical decomposition: each week is divided by its centred 2×52-week moving average, then the ratio is averaged by quarter. Exponential and polynomial trends were tested first; they fitted the S-shaped growth poorly.
- **Key retail periods.** For each period, the average week is compared with a normal week, defined as the median of the 8 weeks before it. France-only periods (sales, August) use French data, and US-only periods (Prime Day, back to school) use US data.
- **Causal versus observed.** The observed comparison between Juno users and non-users is set against a randomised experiment. The test uses a difference of two proportions with a 95% confidence interval (normal approximation). The report states its power limit (about 1,600 members per group, so it can only detect effects of 3 to 4 points) and the multiple-comparison caveat.

## Reproduce it

```bash
pip install -r requirements.txt
python data_generation/generate.py        # writes the 17 CSVs to data/ (fixed seed, about 165 MB)
bash bigquery/load_to_bigquery.sh YOUR_PROJECT_ID   # or bigquery/load_to_bigquery.ps1 on Windows
```

Then run `sql/01_staging.sql` in BigQuery, followed by the queries in `sql/02_*.sql` and `sql/03_*.sql`. The SQL uses the project id `joko-project`: replace it with yours. The CSVs are not committed because of their size; the generator rebuilds them identically.

## Repository layout

```
data_generation/generate.py      synthetic warehouse generator (seeded)
bigquery/                        load scripts and table schemas
sql/01_staging.sql               cleaning layer (BigQuery views)
sql/02_juno_dashboard.sql        queries behind the Juno dashboard
sql/03_revenue_dashboard.sql     queries behind the net revenue dashboard
dashboards/                      dashboard calculations and charts (JavaScript)
report/                          final report, PDF and interactive HTML
docs/dataset_dictionary_fr.md    data dictionary (in French)
docs/planted_data_issues_fr.md   the data issues built into the generator (in French)
```

## Limits

- The data is simulated. Its effects and anomalies were designed to be realistic, so the project demonstrates method, not facts about Joko.
- Recent purchases still pending may be cancelled later, so the last weeks are slightly overstated.
- The onboarding test is small, so "no effect on retention" means "no effect larger than 3 to 4 points".

*Built by Mehdi El Jaafari (B.Sc. Computer Science & Statistics, McGill University), with an AI assistant for code and drafting.*
