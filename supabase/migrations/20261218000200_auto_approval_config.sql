-- Auto-approval is configured per rulebook version, next to the rules it applies to,
-- so it is drafted, published and rolled back together with them.
-- Off by default: a rulebook has to opt in.
alter table rulebook_versions
  add column if not exists auto_approve_enabled boolean not null default false,
  add column if not exists auto_approve_min_clean_pct numeric(5,2) not null default 95
    check (auto_approve_min_clean_pct between 50 and 100);
