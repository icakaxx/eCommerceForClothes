import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const env = {};
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    env[line.slice(0, i)] = line.slice(i + 1);
  }
  return env;
}

const env = loadEnvLocal();
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

const { data: settings } = await sb
  .from('sms_settings')
  .select('master_enabled, test_mode, activation_watermark')
  .limit(1)
  .maybeSingle();

console.log('DB (shared prod Supabase):', settings);

const ac = new AbortController();
setTimeout(() => ac.abort(), 12_000);
for (const path of ['/api/cron/sms-pipeline-status', '/api/cron/econt-sync']) {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 15_000);
  try {
    const res = await fetch(`https://www.modabox.eu${path}`, {
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
      signal: ac.signal,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 160) };
    }
    console.log(`PROD ${path}:`, res.status, JSON.stringify(json, null, 2));
  } catch (e) {
    console.log(`PROD ${path}:`, e.message);
  }
}