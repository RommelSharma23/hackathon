-- Sample data for local development

insert into users (id, full_name, role) values
  ('00000000-0000-0000-0000-000000000001', 'Asha Operator',   'operator'),
  ('00000000-0000-0000-0000-000000000002', 'Vikram Supervisor','supervisor'),
  ('00000000-0000-0000-0000-000000000003', 'Meera Supervisor', 'supervisor'),
  ('00000000-0000-0000-0000-000000000004', 'Rohan Account Mgr','account_manager'),
  ('00000000-0000-0000-0000-000000000005', 'Admin',            'admin');

insert into clients (id, name, code) values
  ('10000000-0000-0000-0000-000000000001', 'Sample Bank', 'SBANK');

insert into cost_rates (client_id, currency, print_per_piece, postage_per_piece, return_mail_cost, sla_penalty_per_day)
values ('10000000-0000-0000-0000-000000000001', 'INR', 2.5000, 12.0000, 30.0000, 50000);

insert into templates (id, client_id, name) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Monthly Statement');

insert into template_versions (id, template_id, version, status, file_path, published_at) values
  ('21000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 1, 'published',
   'SBANK/templates/statement_v1.docx', now());

insert into template_fields (template_version_id, field_name, data_type, required, max_length, is_pii, is_address) values
  ('21000000-0000-0000-0000-000000000001', 'FirstName',  'text',   true,  40, false, false),
  ('21000000-0000-0000-0000-000000000001', 'LastName',   'text',   true,  40, false, false),
  ('21000000-0000-0000-0000-000000000001', 'Addr1',      'text',   true,  40, false, true),
  ('21000000-0000-0000-0000-000000000001', 'Addr2',      'text',   false, 40, false, true),
  ('21000000-0000-0000-0000-000000000001', 'City',       'text',   true,  40, false, true),
  ('21000000-0000-0000-0000-000000000001', 'State',      'text',   true,  2,  false, true),
  ('21000000-0000-0000-0000-000000000001', 'PIN',        'text',   true,  6,  false, true),
  ('21000000-0000-0000-0000-000000000001', 'AccountNo',  'text',   true,  16, true,  false),
  ('21000000-0000-0000-0000-000000000001', 'AmountDue',  'number', true,  null, false, false);

insert into rulebooks (id, client_id, name) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Sample Bank rulebook');

insert into rulebook_versions (id, rulebook_id, version, status, template_version_id, published_at, published_by) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 'published',
   '21000000-0000-0000-0000-000000000001', now(), '00000000-0000-0000-0000-000000000005');

insert into reference_lists (rulebook_version_id, name, items) values
  ('31000000-0000-0000-0000-000000000001', 'pin_to_state',
   '{"110001":"DL","400001":"MH","560001":"KA","600001":"TN"}');

insert into rules (rulebook_version_id, rule_code, name, kind, source_column, target_field, transform, review_status) values
  ('31000000-0000-0000-0000-000000000001', 'MAP-001', 'First name',  'mapping', 'first_name', 'FirstName', '{"trim":true,"case":"title"}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-002', 'Last name',   'mapping', 'last_name',  'LastName',  '{"trim":true,"case":"title"}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-003', 'Address 1',   'mapping', 'addr1',      'Addr1',     '{"trim":true}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-004', 'City',        'mapping', 'city',       'City',      '{"trim":true}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-005', 'State',       'mapping', 'state',      'State',     '{"trim":true,"case":"upper"}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-006', 'PIN',         'mapping', 'pin',        'PIN',       '{"trim":true}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-007', 'Account no',  'mapping', 'account_no', 'AccountNo', '{"trim":true}', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'MAP-008', 'Amount due',  'mapping', 'amount_due', 'AmountDue', '{"trim":true}', 'approved');

insert into rules (rulebook_version_id, rule_code, name, kind, fields, check_type, params, severity, action, message, review_status) values
  ('31000000-0000-0000-0000-000000000001', 'VAL-001', 'No placeholder names', 'validation',
   '{FirstName,LastName}', 'not_placeholder',
   '{"blocked":["NULL","N/A","TEST","[*]"],"trim":true}', 'blocker', 'hold_record',
   'Name field holds a placeholder value that would print as-is.', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'VAL-002', 'PIN format', 'validation',
   '{PIN}', 'format', '{"regex":"^[1-9][0-9]{5}$"}', 'blocker', 'hold_record',
   'PIN must be 6 digits and not start with 0.', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'VAL-003', 'Account number not in clear', 'validation',
   '{AccountNo}', 'pii', '{"patterns":["card"],"allowed_masked":true}', 'blocker', 'hold_record',
   'Full card number must not print.', 'approved'),
  ('31000000-0000-0000-0000-000000000001', 'ADR-001', 'Address check', 'validation',
   '{Addr1,Addr2,City,State,PIN}', 'address',
   '{"lines":["Addr1","Addr2","City","State","PIN"],"required":["Addr1","City","PIN"],"pin_regex":"^[1-9][0-9]{5}$","pin_matches_state":"pin_to_state","max_line_length":40,"normalise":{"Rd":"Road","St":"Street"}}',
   'warning', 'warn', 'Address is incomplete or the PIN does not match the state.', 'approved');
