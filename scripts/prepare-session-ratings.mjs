// Add this feature to an independently downloaded production function. This
// repository's older API entry differs from the currently deployed security
// modules, so replacing that whole entry would also change unrelated behavior.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.resolve(process.argv[2] || '');
const target = path.join(folder, 'metro-api.ts');
if (!process.argv[2] || !fs.existsSync(path.join(folder, 'index.ts')) || !fs.existsSync(target)) {
  throw Error('Pass the metro-api function folder downloaded with Supabase CLI');
}
let source = fs.readFileSync(target, 'utf8');
if (source.includes('session-rating-actions.ts')) throw Error('Session ratings already installed');
const supabaseImport = source.match(/from "([^"]*supabase-js@2\.120\.0)"/);
if (!supabaseImport) throw Error('Unexpected deployed Supabase client version');
function replaceOnce(needle, replacement) {
  if (source.split(needle).length !== 2) throw Error('Unexpected API source: ' + needle.slice(0, 60));
  source = source.replace(needle, replacement);
}
source = 'import { normalizeSessionCriteria, handleSessionRating } from "./session-rating-actions.ts";\n' + source;
replaceOnce('"team_snapshot_page", "teams_list"', '"pwa_rate_session", "team_snapshot_page", "teams_list"');
replaceOnce('if (payload.action === "team_snapshot_page") {',
  'if (payload.action === "pwa_rate_session") return await handleSessionRating(payload, supabase, userId, jsonResponse);\n' +
  '    if (payload.action === "team_snapshot_page") {');
replaceOnce('if (payload.action === "pwa_create_session") {',
  'if (payload.action === "pwa_create_session") {\n' +
  '        let criteria;\n' +
  '        try { criteria = normalizeSessionCriteria(payload.balorazio_irizpideak); }\n' +
  '        catch { return jsonResponse(400, { error: "Balorazio-irizpideak ez dira baliozkoak" }); }');
const duration = 'iraupena_minutuak: duration ?? null';
if (source.split(duration).length !== 3) throw Error('Unexpected training creation source');
source = source.replaceAll(duration, duration + ', ...(criteria === undefined ? {} : { balorazio_irizpideak: criteria })');
// Every guard above passes before changing any staged file.
fs.writeFileSync(target, source);
for (const name of ['session-rating-actions.ts', 'session-actions.ts', 'session-template-actions.ts']) {
  const module = fs.readFileSync(path.join(root, 'backend', name), 'utf8')
    .replace('npm:@supabase/supabase-js@2.120.0', supabaseImport[1]);
  fs.writeFileSync(path.join(folder, name), module);
}
console.log('Prepared training ratings; retained the other deployed API modules.');
