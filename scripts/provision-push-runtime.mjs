import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import postgres from 'postgres';
import { root, projectRef } from './deploy-backend.mjs';
import { supabaseCa } from '../backend/supabase-ca.ts';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), '7metro-push-credentials-'));
try {
  const password = randomBytes(32).toString('hex');
  const sqlFile = path.join(scratch, 'role.sql');
  fs.writeFileSync(sqlFile, `ALTER ROLE metro_push_runtime LOGIN PASSWORD '${password}';`, { mode: 0o600 });
  function cli(args) {
    const result = spawnSync(process.execPath, [path.join(root, 'node_modules/supabase/dist/supabase.js'), ...args], { cwd: root, encoding: 'utf8' });
    // SQL errors may contain the statement; never print the captured output here.
    if (result.status !== 0) throw Error('Credential provisioning command failed');
  }
  cli(['db', 'query', '--linked', '--project-ref', projectRef, '--file', sqlFile]);
  const uri = new URL(`postgresql://metro_push_runtime.${projectRef}@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`);
  uri.password = password; uri.searchParams.set('sslmode', 'verify-full');
  const connection = postgres(uri.href, { ssl: { ca: supabaseCa, rejectUnauthorized: true }, max: 1, prepare: false, connect_timeout: 15, onnotice() {} });
  try {
    const [access] = await connection`SELECT current_user role,
      has_table_privilege(current_user,'public.erabiltzaileak','select') users,
      has_function_privilege(current_user,'public.team_security_action(integer,text,jsonb)','execute') teams,
      has_function_privilege(current_user,'public.push_claim(integer)','execute') queue`;
    if (access.role !== 'metro_push_runtime' || access.users || access.teams || !access.queue) throw Error('Worker privileges did not match the policy');
    console.log(JSON.stringify({ role: access.role, can_read_users: access.users, can_administer_teams: access.teams, can_process_push: access.queue }));
  } finally { await connection.end({ timeout: 2 }); }
  const envFile = path.join(scratch, 'worker.env');
  fs.writeFileSync(envFile, 'METRO_PUSH_DATABASE_URL=' + uri.href + '\n', { mode: 0o600 });
  cli(['secrets', 'set', '--project-ref', projectRef, '--env-file', envFile]);
  console.log('Configured the restricted push connection.');
} catch (error) {
  // Connection strings and passwords never enter application or CI logs.
  console.error(error.code ? 'Worker provisioning failed: ' + error.code : 'Worker provisioning failed');
  process.exitCode = 1;
} finally {
  const resolved = path.resolve(scratch), base = path.resolve(os.tmpdir()) + path.sep;
  if (resolved.startsWith(base) && path.basename(resolved).startsWith('7metro-push-credentials-')) fs.rmSync(resolved, { recursive: true, force: true });
}
