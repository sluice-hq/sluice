-- Project-scoped list endpoints filter by project and order by created_at DESC, id DESC. The composite index
-- serves the filter and the page order, so it replaces the single-column project indexes.
DROP INDEX IF EXISTS idx_jobs_project_id;
DROP INDEX IF EXISTS idx_assets_project_id;
CREATE INDEX IF NOT EXISTS idx_jobs_project_created ON jobs(project_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_assets_project_created ON assets(project_id, created_at DESC, id DESC);

-- Foreign keys without a supporting index make parent deletes and cascades scan the child table.
CREATE INDEX IF NOT EXISTS idx_jobs_asset_id ON jobs(asset_id);
CREATE INDEX IF NOT EXISTS idx_jobs_webhook_endpoint_id ON jobs(webhook_endpoint_id);
CREATE INDEX IF NOT EXISTS idx_jobs_pipeline_version_id ON jobs(pipeline_version_id);
CREATE INDEX IF NOT EXISTS idx_assets_parent_asset_id ON assets(parent_asset_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_job_id ON webhook_deliveries(job_id);
CREATE INDEX IF NOT EXISTS idx_outbox_events_project_id ON outbox_events(project_id);

-- Each of these repeats the leading columns of a unique constraint or unique index that already exists:
-- api_keys.key_hash UNIQUE (V8), step_runs_job_step_unique (job_id, step_id) (V14),
-- run_attempts_job_number_unique (job_id, attempt_number) (V15) and
-- webhook_delivery_attempt_number_unique (delivery_id, attempt_number) (V15).
DROP INDEX IF EXISTS idx_api_keys_key_hash;
DROP INDEX IF EXISTS idx_step_runs_job;
DROP INDEX IF EXISTS idx_run_attempts_job;
DROP INDEX IF EXISTS idx_webhook_delivery_attempts_delivery;

-- The pollers only read PENDING rows (WHERE status = 'PENDING' AND next_attempt_at <= now ORDER BY created_at,
-- and the PENDING backlog gauges), so finished rows need not be kept in the index.
DROP INDEX IF EXISTS idx_outbox_events_pending;
CREATE INDEX IF NOT EXISTS idx_outbox_events_pending
    ON outbox_events(next_attempt_at, created_at) WHERE status = 'PENDING';
DROP INDEX IF EXISTS idx_webhook_deliveries_due;
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due
    ON webhook_deliveries(next_attempt_at, created_at) WHERE status = 'PENDING';

-- UserRepository.findByEmailIgnoreCase generates upper(email) = upper(?), which the plain UNIQUE index on email
-- cannot serve. A non-unique expression index keeps the existing uniqueness rules unchanged.
CREATE INDEX IF NOT EXISTS idx_users_email_upper ON users(upper(email));
