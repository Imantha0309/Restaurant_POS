#!/bin/sh
set -eu

# Simple scheduled backup loop. For production prefer a managed cron/systemd timer.
# Requires S3_* / AWS_* env vars when uploading to S3.

CRON="${BACKUP_SCHEDULE_CRON:-0 2 * * *}"
echo "backup sidecar started (schedule: $CRON) - running simple daily loop"

run_backup() {
  ts=$(date -u +"%Y%m%dT%H%M%SZ")
  file="/backups/lankaserve_sync_${ts}.sql.gz"
  echo "creating backup $file"
  pg_dump -h "${POSTGRES_HOST:-postgres}" -U "${POSTGRES_USER:-lankaserve}" -d "${POSTGRES_DB:-lankaserve_sync}" | gzip > "$file"
  echo "backup created: $(ls -lh "$file" | awk '{print $5}')"
  if [ -n "${S3_BUCKET:-}" ]; then
    if command -v aws >/dev/null 2>&1; then
      aws s3 cp "$file" "s3://${S3_BUCKET}/db/${file##*/}" --region "${S3_REGION:-ap-south-1}"
      echo "uploaded to s3://${S3_BUCKET}/db/"
    else
      echo "aws cli not installed in image; backup left in /backups volume"
    fi
  else
    echo "S3_BUCKET not set; backup left in /backups volume"
  fi
}

# Run once on start for smoke confidence, then sleep 24h loop (keeps container simple/portable).
run_backup || echo "initial backup failed"
while true; do
  sleep 86400
  run_backup || echo "scheduled backup failed"
done
