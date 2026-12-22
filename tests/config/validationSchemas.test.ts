import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPollSubmissionSchema } from '../../src/slack/handlers/views.js';

const valid = {
  selectedChannel: 'C123',
  question: 'Lunch?',
  opt1: 'Pizza',
  opt2: 'Sushi',
};

function messages(input: Record<string, unknown>): Record<string, string[]> {
  const result = createPollSubmissionSchema.safeParse(input);
  if (result.success) return {};
  const byField: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    (byField[field] ??= []).push(issue.message);
  }
  return byField;
}

describe('createPollSubmissionSchema messages shown in the Slack modal', () => {
  it('accepts a minimal poll and a fully filled one', () => {
    expect(createPollSubmissionSchema.safeParse(valid).success).toBe(true);
    const full = createPollSubmissionSchema.safeParse({
      ...valid,
      opt3: 'Tacos',
      opt4: 'Ramen',
      quorumTarget: 70,
    });
    expect(full.success).toBe(true);
    if (full.success) expect(full.data.quorumTarget).toBe(70);
  });

  it('reports empty required fields', () => {
    expect(messages({ ...valid, selectedChannel: '' })).toEqual({
      selectedChannel: ['Please select a channel for this poll'],
    });
    expect(messages({ ...valid, question: '' })).toEqual({
      question: ['Please provide a poll question'],
    });
    expect(messages({ ...valid, opt1: '' })).toEqual({ opt1: ['Option 1 is required'] });
    expect(messages({ ...valid, opt2: '' })).toEqual({ opt2: ['Option 2 is required'] });
  });

  it('reports length limits', () => {
    expect(messages({ ...valid, question: 'q'.repeat(151) })).toEqual({
      question: ['Question must not exceed 150 characters'],
    });
    expect(messages({ ...valid, question: 'q'.repeat(150) })).toEqual({});
    for (const n of [1, 2, 3, 4]) {
      expect(messages({ ...valid, [`opt${n}`]: 'o'.repeat(201) })).toEqual({
        [`opt${n}`]: [`Option ${n} must not exceed 200 characters`],
      });
    }
  });

  it('reports quorum problems with the same wording as before', () => {
    const range = 'Quorum target must be an integer between 51 and 100';
    expect(messages({ ...valid, quorumTarget: Number('abc') })).toEqual({ quorumTarget: [range] });
    expect(messages({ ...valid, quorumTarget: 70.5 })).toEqual({ quorumTarget: [range] });
    expect(messages({ ...valid, quorumTarget: 50 })).toEqual({
      quorumTarget: ['Quorum requires a strict majority (51% to 100%)'],
    });
    expect(messages({ ...valid, quorumTarget: 101 })).toEqual({
      quorumTarget: ['Quorum target must be between 51 and 100'],
    });
    expect(messages({ ...valid, quorumTarget: 51 })).toEqual({});
    expect(messages({ ...valid, quorumTarget: 100 })).toEqual({});
    expect(messages({ ...valid, quorumTarget: undefined })).toEqual({});
  });
});

describe('environment schema', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadEnv() {
    vi.resetModules();
    return (await import('../../src/config/env.js')).env;
  }

  it('defaults PORT to the number 3000 and parses an explicit PORT', async () => {
    vi.stubEnv('PORT', undefined as unknown as string);
    delete process.env.PORT;
    expect((await loadEnv()).PORT).toBe(3000);
    vi.stubEnv('PORT', '3015');
    expect((await loadEnv()).PORT).toBe(3015);
  });

  it('turns SLACK_SOCKET_MODE into a boolean', async () => {
    delete process.env.SLACK_SOCKET_MODE;
    expect((await loadEnv()).SLACK_SOCKET_MODE).toBe(false);
    vi.stubEnv('SLACK_SOCKET_MODE', 'true');
    expect((await loadEnv()).SLACK_SOCKET_MODE).toBe(true);
    vi.stubEnv('SLACK_SOCKET_MODE', 'false');
    expect((await loadEnv()).SLACK_SOCKET_MODE).toBe(false);
  });

  it('rejects a short APP_SECRET_SALT and a missing signing secret', async () => {
    vi.stubEnv('APP_SECRET_SALT', 'short');
    await expect(loadEnv()).rejects.toThrow(/APP_SECRET_SALT must be at least 16 characters/);
    vi.unstubAllEnvs();
    vi.stubEnv('SLACK_SIGNING_SECRET', '');
    await expect(loadEnv()).rejects.toThrow(/SLACK_SIGNING_SECRET is required/);
  });

  it('defaults NODE_ENV to development and rejects unknown values', async () => {
    delete process.env.NODE_ENV;
    expect((await loadEnv()).NODE_ENV).toBe('development');
    vi.stubEnv('NODE_ENV', 'staging');
    await expect(loadEnv()).rejects.toThrow();
  });
});
