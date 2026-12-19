-- Reading records from PDFs is configured per rulebook version, like auto-approval, so it is
-- drafted, published and rolled back together with the rules.
-- Off by default: a template has to opt in before its clients' PDFs are sent to the AI.
-- Shape: { enabled, labels: { column: "label on the PDF" }, instructions, model } (model '' = app default).
alter table rulebook_versions
  add column if not exists pdf_extraction jsonb not null default '{"enabled": false}';
