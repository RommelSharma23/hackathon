-- The separator a client's CSV files use (comma, semicolon, tab, pipe...). Set when a template is created
-- from a sample CSV, and used to read every file uploaded against that template.
alter table template_versions
  add column if not exists csv_delimiter text not null default ','
    check (char_length(csv_delimiter) = 1);
