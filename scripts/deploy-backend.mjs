import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const projectRef = 'txkjflrtoziscqcytpbc';
export const canonicalSql = source => source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
export const checksum = source => createHash('sha256').update(canonicalSql(source)).digest('hex');
const literal = value => "'" + value.replaceAll("'", "''") + "'";
export function migrationSql(name, source) {
  if (!/^\d{8,14}_[a-z0-9_]+\.sql$/.test(name)) throw Error('Invalid migration filename');
  const hash = checksum(source), delimiter = '$metro_' + hash.slice(0, 16) + '$';
  const body = canonicalSql(source).replace(/^\s*BEGIN\s*;\s*$/m, '').replace(/COMMIT\s*;\s*$/i, '');
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;\s*$/mi.test(body) || body.includes(delimiter)) throw Error('Unsupported transaction in ' + name);
  return `DO $deploy$ BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('7metro-schema-deploy',0));
 IF EXISTS(SELECT 1 FROM public.metro_deployments WHERE version=${literal(name)}) THEN
  IF NOT EXISTS(SELECT 1 FROM public.metro_deployments WHERE version=${literal(name)} AND checksum=${literal(hash)}) THEN RAISE EXCEPTION 'Applied migration checksum mismatch'; END IF;
  RETURN;
 END IF;
 EXECUTE ${delimiter}${body}${delimiter};
 INSERT INTO public.metro_deployments(version,checksum) VALUES(${literal(name)},${literal(hash)});
END $deploy$;`;
}

const ledgerSql = `CREATE TABLE IF NOT EXISTS public.metro_deployments(version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.metro_deployments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.metro_deployments FROM PUBLIC,anon,authenticated,service_role;`;

function cli(args, workdir) {
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/supabase/dist/supabase.js'), ...args], {
    cwd: workdir, encoding: 'utf8', env: process.env, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) {
    // Migration SQL contains no runtime credentials. Never print environment values.
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.stdout) process.stderr.write(result.stdout);
    throw Error('Backend command failed');
  }
  return result.stdout;
}

export function main(args = process.argv.slice(2)) {
  const directory = path.join(root, 'backend/migrations');
  const files = fs.readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
  const baseline = args.find(arg => arg.startsWith('--baseline-through='))?.split('=')[1];
  if (baseline && baseline !== '20261201141000') throw Error('Unrecognized baseline checkpoint');
  if (args.includes('--dry-run')) {
    for (const name of files) migrationSql(name, fs.readFileSync(path.join(directory, name), 'utf8'));
    console.log(JSON.stringify({ project: projectRef, migrations: files, functions: ['metro-api', 'metro-push'] }));
    return;
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), '7metro-deploy-'));
  try {
    fs.mkdirSync(path.join(scratch, 'supabase/functions'), { recursive: true });
    fs.writeFileSync(path.join(scratch, 'supabase/config.toml'), 'project_id = "7metro"\n[functions.metro-api]\nverify_jwt = false\n[functions.metro-push]\nverify_jwt = false\n');
    const query = sql => {
      const file = path.join(scratch, 'query.sql'); fs.writeFileSync(file, sql);
      return cli(['db', 'query', '--linked', '--project-ref', projectRef, '--file', file], scratch);
    };
    query(ledgerSql);
    if (baseline) {
      const previous = files.filter(name => name.split('_')[0] <= baseline);
      query(`DO $baseline$ BEGIN
 IF to_regprocedure('public.sync_authorized_rows(integer,jsonb)') IS NULL OR to_regprocedure('public.consume_auth_attempt(text,text,text)') IS NULL THEN RAISE EXCEPTION 'Baseline checkpoint is not installed'; END IF;
 ${previous.map(name => `INSERT INTO public.metro_deployments(version,checksum) VALUES(${literal(name)},${literal(checksum(fs.readFileSync(path.join(directory, name), 'utf8')))}) ON CONFLICT DO NOTHING;`).join('\n')}
 END $baseline$;`);
      console.log('Recorded the installed baseline checkpoint.');
      if (args.includes('--baseline-only')) return;
    }
    for (const name of files) {
      // The SQL block also checks inside its transaction; this avoids a separate
      // management API round trip for every already-installed baseline file.
      if (!query.state) {
        const output = query('SELECT version,checksum FROM public.metro_deployments ORDER BY version');
        const state = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
        query.state = new Map(state.rows.map(row => [row.version, row.checksum]));
        if ([...query.state.keys()].some(version => !files.includes(version))) throw Error('Installed migration is missing from source control');
      }
      const expected = checksum(fs.readFileSync(path.join(directory, name), 'utf8'));
      if (query.state.has(name)) {
        if (query.state.get(name) !== expected) throw Error('Applied migration checksum mismatch: ' + name);
        continue;
      }
      query(migrationSql(name, fs.readFileSync(path.join(directory, name), 'utf8')));
      console.log('Verified migration: ' + name);
    }
    if (args.includes('--migrate-only')) return;
    const secrets = cli(['secrets', 'list', '--project-ref', projectRef, '--output', 'json'], scratch);
    if (!secrets.includes('METRO_PUSH_DATABASE_URL')) throw Error('Configure METRO_PUSH_DATABASE_URL before deploying the restricted push worker');
    for (const [name, module] of [['metro-api', 'metro-api.ts'], ['metro-push', 'push-entry.ts']]) {
      const folder = path.join(scratch, 'supabase/functions', name); fs.mkdirSync(folder, { recursive: true });
      for (const file of fs.readdirSync(path.join(root, 'backend'))) {
        if (file.endsWith('.ts') || ['package.json', 'deno.json', 'deno.lock'].includes(file)) fs.copyFileSync(path.join(root, 'backend', file), path.join(folder, file));
      }
      fs.copyFileSync(path.join(root, 'insights-data.js'), path.join(scratch, 'supabase/functions/insights-data.js'));
      fs.writeFileSync(path.join(folder, 'index.ts'), `import ${JSON.stringify('./' + module)};\n`);
      // The same frozen dependency graph is used in verification and deployment.
      fs.copyFileSync(path.join(root, 'backend/deno.lock'), path.join(folder, 'deno.lock'));
      fs.writeFileSync(path.join(folder, 'deno.json'), JSON.stringify({ lock: { path: 'deno.lock', frozen: true }, nodeModulesDir: 'auto' }));
      console.log(cli(['functions', 'deploy', name, '--project-ref', projectRef, '--use-api'], scratch));
    }
  } finally {
    // Only the newly-created, checked temporary workspace is removed.
    const resolved = path.resolve(scratch), base = path.resolve(os.tmpdir()) + path.sep;
    if (resolved.startsWith(base) && path.basename(resolved).startsWith('7metro-deploy-')) fs.rmSync(resolved, { recursive: true, force: true });
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
