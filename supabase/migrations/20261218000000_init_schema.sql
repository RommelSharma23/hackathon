-- Mail Data QA Platform: initial schema (feature-map.md §9)

-- ========== Enums ==========
create type user_role        as enum ('admin','supervisor','operator','account_manager');
create type version_status   as enum ('draft','in_review','published','retired');
create type rule_kind        as enum ('mapping','validation');
create type check_type       as enum (
  'required','not_placeholder','format','length','data_type','allowed_values',
  'range','date','cross_field','sum_check','unique','lookup','address','pii',
  'trailer_total','template_match'
);
create type severity         as enum ('blocker','warning','info');
create type rule_action      as enum ('block_job','hold_record','warn','auto_fix');
create type review_status    as enum ('pending','approved','edited','rejected');
create type job_source       as enum ('manual','watched_folder');
create type job_status       as enum (
  'uploaded','checking','summary','resolving','rechecking','deciding',
  'awaiting_approval','previewing','releasing','released','held','rejected','closed'
);
create type record_status    as enum ('clean','flagged','fixed','held','released');
create type issue_status     as enum ('open','fixed','waived');
create type edit_source      as enum ('manual','autopilot','address_suggestion','bulk');
create type release_strategy as enum ('release_all','partial','hold_all','reject');
create type approval_status  as enum ('pending','approved','rejected');

-- ========== People and clients ==========
create table users (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null,
  role        user_role not null default 'operator',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table clients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code        text not null unique,
  created_at  timestamptz not null default now()
);

-- ========== Flow design ==========
create table templates (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references clients(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table template_versions (
  id            uuid primary key default gen_random_uuid(),
  template_id   uuid not null references templates(id) on delete cascade,
  version       int  not null,
  status        version_status not null default 'draft',
  file_path     text not null,
  created_by    uuid references users(id),
  created_at    timestamptz not null default now(),
  published_at  timestamptz,
  unique (template_id, version)
);

create table template_fields (
  id                   uuid primary key default gen_random_uuid(),
  template_version_id  uuid not null references template_versions(id) on delete cascade,
  field_name           text not null,
  data_type            text not null default 'text',
  required             boolean not null default false,
  max_length           int,
  format               text,
  is_pii               boolean not null default false,
  is_address           boolean not null default false,
  unique (template_version_id, field_name)
);

-- client_id null = global base rulebook that client rulebooks inherit from
create table rulebooks (
  id                  uuid primary key default gen_random_uuid(),
  client_id           uuid references clients(id) on delete cascade,
  parent_rulebook_id  uuid references rulebooks(id),
  name                text not null,
  created_at          timestamptz not null default now()
);

create table rulebook_versions (
  id                   uuid primary key default gen_random_uuid(),
  rulebook_id          uuid not null references rulebooks(id) on delete cascade,
  version              int  not null,
  status               version_status not null default 'draft',
  template_version_id  uuid references template_versions(id),
  notes                text,
  created_by           uuid references users(id),
  published_by         uuid references users(id),
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  unique (rulebook_id, version)
);

create table source_documents (
  id                   uuid primary key default gen_random_uuid(),
  rulebook_version_id  uuid not null references rulebook_versions(id) on delete cascade,
  file_path            text not null,
  file_type            text not null check (file_type in ('xlsx','csv','pdf','docx','yaml','json')),
  uploaded_by          uuid references users(id),
  created_at           timestamptz not null default now()
);

create table rules (
  id                     uuid primary key default gen_random_uuid(),
  rulebook_version_id    uuid not null references rulebook_versions(id) on delete cascade,
  rule_code              text not null,
  name                   text not null,
  kind                   rule_kind not null,
  -- mapping
  source_column          text,
  target_field           text,
  transform              jsonb,
  -- validation
  fields                 text[] not null default '{}',
  check_type             check_type,
  params                 jsonb not null default '{}',
  condition              jsonb,
  severity               severity not null default 'warning',
  action                 rule_action not null default 'warn',
  fix                    jsonb,
  message                text,
  -- source linking
  source_document_id     uuid references source_documents(id),
  source_page            int,
  source_ref             text,
  source_quote           text,
  extraction_confidence  numeric(4,3),
  review_status          review_status not null default 'pending',
  reviewed_by            uuid references users(id),
  reviewed_at            timestamptz,
  created_at             timestamptz not null default now(),
  unique (rulebook_version_id, rule_code),
  check (
    (kind = 'mapping'    and source_column is not null and target_field is not null) or
    (kind = 'validation' and check_type is not null)
  )
);

create table reference_lists (
  id                   uuid primary key default gen_random_uuid(),
  rulebook_version_id  uuid not null references rulebook_versions(id) on delete cascade,
  name                 text not null,
  items                jsonb not null,
  created_at           timestamptz not null default now(),
  unique (rulebook_version_id, name)
);

-- ========== Job run: steps 1-3 ==========
create table jobs (
  id                   uuid primary key default gen_random_uuid(),
  client_id            uuid not null references clients(id),
  rulebook_version_id  uuid not null references rulebook_versions(id),
  template_version_id  uuid not null references template_versions(id),
  name                 text not null,
  source               job_source not null default 'manual',
  status               job_status not null default 'uploaded',
  record_count         int check (record_count between 0 and 1000),
  flagged_count        int,
  health_score         numeric(5,2),
  health_score_after   numeric(5,2),
  duplicate_of_job_id  uuid references jobs(id),
  created_by           uuid references users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  released_at          timestamptz,
  closed_at            timestamptz
);
create index on jobs (status);
create index on jobs (client_id, created_at desc);

create table job_files (
  id                     uuid primary key default gen_random_uuid(),
  job_id                 uuid not null unique references jobs(id) on delete cascade,
  file_path              text not null,
  file_name              text not null check (lower(file_name) like '%.csv'),
  file_hash              text not null,
  size_bytes             bigint,
  row_count              int not null check (row_count between 0 and 1000),
  column_headers         text[],
  trailer_record_count   int,
  trailer_control_total  numeric,
  created_at             timestamptz not null default now()
);
create index on job_files (file_hash);

create table column_profiles (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references jobs(id) on delete cascade,
  column_name     text not null,
  fill_rate       numeric(5,2),
  distinct_count  int,
  top_patterns    jsonb,
  min_value       text,
  max_value       text,
  unique (job_id, column_name)
);

create table records (
  id             bigint generated always as identity primary key,
  job_id         uuid not null references jobs(id) on delete cascade,
  row_number     int  not null check (row_number between 1 and 1000),
  data           jsonb not null,
  original_data  jsonb not null,
  record_hash    text,
  status         record_status not null default 'clean',
  is_seed        boolean not null default false,
  unique (job_id, row_number)
);
create index on records (job_id, status);
create index on records (record_hash);

create table issues (
  id             bigint generated always as identity primary key,
  job_id         uuid not null references jobs(id) on delete cascade,
  record_id      bigint references records(id) on delete cascade,
  rule_id        uuid references rules(id),
  field          text,
  severity       severity not null,
  status         issue_status not null default 'open',
  message        text not null,
  suggested_fix  jsonb,
  detected_in    text not null default 'initial' check (detected_in in ('initial','recheck')),
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);
create index on issues (job_id, status, severity);
create index on issues (record_id);

-- ========== Resolve and step 4 ==========
create table record_edits (
  id          bigint generated always as identity primary key,
  record_id   bigint not null references records(id) on delete cascade,
  issue_id    bigint references issues(id),
  field       text not null,
  old_value   text,
  new_value   text,
  source      edit_source not null default 'manual',
  accepted    boolean,
  edited_by   uuid references users(id),
  created_at  timestamptz not null default now()
);
create index on record_edits (record_id);

create table waivers (
  id          uuid primary key default gen_random_uuid(),
  issue_id    bigint not null unique references issues(id) on delete cascade,
  reason      text not null check (length(trim(reason)) >= 10),
  waived_by   uuid not null references users(id),
  created_at  timestamptz not null default now()
);

create table comments (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs(id) on delete cascade,
  record_id   bigint references records(id) on delete cascade,
  issue_id    bigint references issues(id) on delete cascade,
  body        text not null,
  author_id   uuid not null references users(id),
  created_at  timestamptz not null default now()
);

-- ========== Steps 5-8 ==========
create table decisions (
  id                   uuid primary key default gen_random_uuid(),
  job_id               uuid not null references jobs(id) on delete cascade,
  strategy             release_strategy not null,
  cost_estimate        jsonb,
  compared_strategies  jsonb,
  rationale            text,
  decided_by           uuid not null references users(id),
  created_at           timestamptz not null default now()
);

-- App rule (no login yet): approver must be supervisor/admin,
-- and the second approver must differ from the first.
create table approvals (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references jobs(id) on delete cascade,
  decision_id     uuid not null references decisions(id) on delete cascade,
  approval_order  smallint not null default 1 check (approval_order in (1,2)),
  approver_id     uuid references users(id),
  status          approval_status not null default 'pending',
  comment         text,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (decision_id, approval_order)
);

create table previews (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references jobs(id) on delete cascade,
  record_id     bigint references records(id),
  kind          text not null check (kind in ('edge_case','seed','sample')),
  preview_path  text not null,
  created_at    timestamptz not null default now()
);

create table releases (
  id                uuid primary key default gen_random_uuid(),
  job_id            uuid not null unique references jobs(id) on delete cascade,
  decision_id       uuid not null references decisions(id),
  released_count    int not null,
  held_count        int not null default 0,
  output_pack_path  text,
  released_by       uuid not null references users(id),
  released_at       timestamptz not null default now()
);

-- ========== Step 9, settings, audit ==========
create table close_outs (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null unique references jobs(id) on delete cascade,
  root_cause_memo  text,
  handover_note    text,
  client_actions   jsonb not null default '[]',
  created_at       timestamptz not null default now()
);

create table autonomy_stats (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references clients(id) on delete cascade,
  check_type        check_type not null,
  accepted_count    int not null default 0,
  overridden_count  int not null default 0,
  autonomy_level    smallint not null default 0 check (autonomy_level between 0 and 3),
  updated_at        timestamptz not null default now(),
  unique (client_id, check_type)
);

create table cost_rates (
  id                   uuid primary key default gen_random_uuid(),
  client_id            uuid not null unique references clients(id) on delete cascade,
  currency             char(3) not null,
  print_per_piece      numeric(10,4),
  postage_per_piece    numeric(10,4),
  return_mail_cost     numeric(10,4),
  sla_penalty_per_day  numeric(12,2),
  updated_at           timestamptz not null default now()
);

create table watched_folders (
  id                       uuid primary key default gen_random_uuid(),
  client_id                uuid not null references clients(id) on delete cascade,
  protocol                 text not null check (protocol in ('sftp','storage_bucket')),
  host                     text,
  path                     text not null,
  credentials_secret_name  text,
  active                   boolean not null default true,
  last_polled_at           timestamptz
);

create table audit_log (
  id           bigint generated always as identity primary key,
  actor_id     uuid references users(id),
  action       text not null,
  entity_type  text not null,
  entity_id    text not null,
  before       jsonb,
  after        jsonb,
  created_at   timestamptz not null default now()
);
create index on audit_log (created_at desc);

-- ========== Triggers ==========
create function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger jobs_set_updated_at before update on jobs
  for each row execute function set_updated_at();

-- ========== Access without login (§9.9) ==========
-- RLS on, no policies: anon key can do nothing; the service role bypasses RLS.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ========== Storage buckets (all private) ==========
insert into storage.buckets (id, name, public) values
  ('templates',  'templates',  false),
  ('rulebooks',  'rulebooks',  false),
  ('job-files',  'job-files',  false),
  ('previews',   'previews',   false),
  ('outputs',    'outputs',    false)
on conflict (id) do nothing;
