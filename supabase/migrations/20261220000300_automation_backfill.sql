-- Backfill: give every rulebook version made before the Automation settings the explicit defaults
-- (manual upload in, download only out, after close-out). Only rows still empty are touched.
update rulebook_versions
set automation = '{
  "incoming": {"source": "manual", "location": "", "pattern": "", "frequency": "1h", "archive": false},
  "outgoing": {"trigger": "closeout", "destination": "download", "location": "", "filename": "", "notify": "", "includeExceptions": false}
}'::jsonb
where automation = '{}'::jsonb;
