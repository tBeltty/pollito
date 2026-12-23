import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDatabaseUrl } from '../../src/db/databaseUrl.js';

const schemaDirectory = path.resolve(import.meta.dirname, '../../prisma');

describe('resolveDatabaseUrl', () => {
  it('resolves relative paths from the prisma directory', () => {
    expect(resolveDatabaseUrl('file:./dev.db')).toBe(`file:${schemaDirectory}/dev.db`);
    expect(resolveDatabaseUrl('file:../data/dev.db')).toBe(
      `file:${path.dirname(schemaDirectory)}/data/dev.db`
    );
  });

  it('keeps absolute paths', () => {
    expect(resolveDatabaseUrl('file:/var/lib/pollito/app.db')).toBe('file:/var/lib/pollito/app.db');
  });

  it('drops connection parameters instead of making them part of the file name', () => {
    expect(resolveDatabaseUrl('file:./dev.db?connection_limit=1')).toBe(
      `file:${schemaDirectory}/dev.db`
    );
  });
});
