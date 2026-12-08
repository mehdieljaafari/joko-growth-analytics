#!/usr/bin/env bash
# Charge toutes les tables CSV du projet Joko (data/) dans BigQuery avec les schémas de bigquery/schemas/.
# Usage : ./bigquery/load_to_bigquery.sh mon-projet-gcp [dataset=joko] [location=EU]
# Prérequis : Google Cloud SDK (bq) installé et `gcloud auth login` effectué.
set -uo pipefail
PROJECT="${1:?Usage: $0 PROJECT_ID [DATASET] [LOCATION]}"
DATASET="${2:-joko}"
LOCATION="${3:-EU}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="$HERE/../data"

bq --project_id="$PROJECT" show --format=none "$PROJECT:$DATASET" >/dev/null 2>&1 || \
  bq --project_id="$PROJECT" --location="$LOCATION" mk --dataset \
     --description "Joko - dataset simule (projet portfolio)" "$PROJECT:$DATASET" || exit 1

ok=0; failed=()
for f in "$DATA"/*.csv; do
  t="$(basename "$f" .csv)"
  echo "-> $t"
  if bq --project_id="$PROJECT" --location="$LOCATION" load --replace --source_format=CSV \
        --skip_leading_rows=1 --allow_quoted_newlines "$PROJECT:$DATASET.$t" "$f" "$HERE/schemas/$t.json"; then
    ok=$((ok+1))
  else
    failed+=("$t")
  fi
done
echo "$ok tables chargées dans $PROJECT:$DATASET"
[ ${#failed[@]} -eq 0 ] || { echo "En échec : ${failed[*]}"; exit 1; }
