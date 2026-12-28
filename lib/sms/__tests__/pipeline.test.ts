import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { isAutomaticSmsPipelineActive, isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';

describe('sms pipeline kill switch', () => {
  const prev = process.env.SMS_ENABLED;

  afterEach(() => {
    if (prev === undefined) delete process.env.SMS_ENABLED;
    else process.env.SMS_ENABLED = prev;
  });

  it('SMS_ENABLED=false blocks pipeline regardless of master_enabled', () => {
    process.env.SMS_ENABLED = 'false';
    expect(isSmsEnvKillSwitchOff()).toBe(true);
    expect(
      isAutomaticSmsPipelineActive({
        master_enabled: true,
        test_mode: false,
      } as never)
    ).toBe(false);
  });

  it('requires both SMS_ENABLED and master_enabled', () => {
    process.env.SMS_ENABLED = 'true';
    expect(
      isAutomaticSmsPipelineActive({
        master_enabled: true,
        test_mode: false,
      } as never)
    ).toBe(true);
    expect(
      isAutomaticSmsPipelineActive({
        master_enabled: false,
        test_mode: false,
      } as never)
    ).toBe(false);
  });
});