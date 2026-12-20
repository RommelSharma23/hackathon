-- How a template's files arrive and where its finished files are sent, set per rulebook version
-- like auto-approval and PDF reading, so it is drafted, published and rolled back with the rules.
-- Stored only for now: nothing picks files up or sends them yet.
-- Shape: { incoming: { source, location, pattern, frequency, archive },
--          outgoing: { trigger, destination, location, filename, notify, includeExceptions } }
alter table rulebook_versions
  add column if not exists automation jsonb not null default '{}';
