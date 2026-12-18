-- The app's server code connects with the service role key. New Supabase projects don't
-- auto-grant API roles on tables created via SQL, so grant it explicitly.
-- anon and authenticated are deliberately NOT granted: with no login, the browser must
-- never reach these tables directly (feature-map.md §9.9).

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
