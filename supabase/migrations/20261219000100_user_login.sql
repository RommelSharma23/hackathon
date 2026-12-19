-- Per-user sign-in: every person has their own email and password.
-- Passwords are stored only as salted scrypt hashes, never in clear.
alter table users
  add column if not exists email               text,
  add column if not exists password_hash       text,
  add column if not exists password_changed_at timestamptz;

create unique index if not exists users_email_key on users (lower(email)) where email is not null;
