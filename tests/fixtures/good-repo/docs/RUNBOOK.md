# Runbook

## Rollback

Redeploy the previous image tag and confirm `/healthz` returns `ok`.

## Backup and restore

Nightly database backups are kept for 30 days. To restore, load the latest dump
into a fresh database and point the service at it; a restore test runs monthly.
