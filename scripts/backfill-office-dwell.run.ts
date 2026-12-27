/**
 * Run: npx vitest run scripts/backfill-office-dwell.run.ts
 * Apply: BACKFILL_APPLY=1 npx vitest run scripts/backfill-office-dwell.run.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

function loadEnvLocal() {
  const path = resolve(process.cwd(), '.env.local');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

describe('office dwell backfill runner', () => {
  it(
    'dry-run or apply from .env.local',
    async () => {
      loadEnvLocal();
      if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
        expect.fail('Missing Supabase env in .env.local');
      }
      const { backfillOfficeDwellTimestamps } = await import('@/lib/econt/backfill-office-dwell');
      const apply = process.env.BACKFILL_APPLY === '1';
      const result = await backfillOfficeDwellTimestamps({ dryRun: !apply, limit: 800 });
      // eslint-disable-next-line no-console
      console.log(JSON.stringify(result, null, 2));
      expect(result.scanned).toBeGreaterThan(0);
    },
    600_000
  );
});