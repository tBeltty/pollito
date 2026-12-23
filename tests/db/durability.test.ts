import { describe, expect, it } from 'vitest';
import { initSqlitePragmas, prisma } from '../../src/db/prisma.js';

const SYNCHRONOUS_FULL = 2;

const readSynchronous = async (): Promise<number> => {
  const [row] = await prisma.$queryRaw<[{ synchronous: number | bigint }]>`PRAGMA synchronous`;
  return Number(row.synchronous);
};

describe('SQLite durability', () => {
  it('syncs every commit to disk, before and after the startup pragmas', async () => {
    expect(await readSynchronous()).toBe(SYNCHRONOUS_FULL);

    await initSqlitePragmas();
    expect(await prisma.$queryRaw`PRAGMA journal_mode`).toEqual([{ journal_mode: 'wal' }]);
    expect(await readSynchronous()).toBe(SYNCHRONOUS_FULL);
  });
});
