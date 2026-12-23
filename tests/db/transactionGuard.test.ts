import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSqliteAdapter, prisma } from '../../src/db/prisma.js';
import { PollService } from '../../src/services/pollService.js';

const WORKSPACE_ID = 'T_TRANSACTION_GUARD';
const POLL_ID = 'guarded-poll';
const OPTION_ID = 'guarded-option';

const pause = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

const writeNudge = (id: string) =>
  prisma.nudgeLog.create({ data: { id, pollId: POLL_ID, recipientId: 'U1' } });

const countNudges = () => prisma.nudgeLog.count({ where: { pollId: POLL_ID } });

/** Opens a transaction that writes, stays open for a moment and then rolls back. */
async function startFailingTransaction(): Promise<{ finished: Promise<unknown> }> {
  let markOpen = (): void => {};
  const opened = new Promise<void>((resolve) => {
    markOpen = resolve;
  });
  const finished = prisma
    .$transaction(async (tx) => {
      await tx.nudgeLog.create({ data: { id: 'undone', pollId: POLL_ID, recipientId: 'U1' } });
      markOpen();
      await pause(20);
      throw new Error('forced rollback');
    })
    .catch((error: unknown) => error);
  await opened;
  return { finished };
}

describe('transaction guard', () => {
  beforeEach(async () => {
    await prisma.workspace.deleteMany({ where: { id: WORKSPACE_ID } });
    await prisma.workspace.create({
      data: {
        id: WORKSPACE_ID,
        teamName: 'Guard',
        botToken: 'invented',
        polls: {
          create: {
            id: POLL_ID,
            channelId: 'C1',
            messageTs: '1.1',
            creatorId: 'U1',
            question: 'Guarded?',
            options: { create: [{ id: OPTION_ID, index: 0, text: 'Yes' }] },
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.workspace.deleteMany({ where: { id: WORKSPACE_ID } });
  });

  describe('writes issued while another transaction rolls back', () => {
    const insertSql = `INSERT INTO nudge_logs (id, pollId, recipientId, sentAt) VALUES ('kept', '${POLL_ID}', 'U1', 0)`;

    it.each<[string, () => Promise<unknown>]>([
      ['model query', () => writeNudge('kept')],
      [
        'tagged raw SQL',
        () =>
          prisma.$executeRaw`INSERT INTO nudge_logs (id, pollId, recipientId, sentAt) VALUES ('kept', ${POLL_ID}, 'U1', 0)`,
      ],
      ['raw SQL returning rows', () => prisma.$queryRawUnsafe(`${insertSql} RETURNING id`)],
      ['list transaction', () => prisma.$transaction([writeNudge('kept')])],
      [
        'callback transaction',
        () =>
          prisma.$transaction((tx) =>
            tx.nudgeLog.create({ data: { id: 'kept', pollId: POLL_ID, recipientId: 'U1' } })
          ),
      ],
    ])('keeps a %s', async (_name, write) => {
      const { finished } = await startFailingTransaction();
      await write();
      expect(await finished).toMatchObject({ message: 'forced rollback' });

      const stored = await prisma.nudgeLog.findMany({ where: { pollId: POLL_ID } });
      expect(stored.map((nudge) => nudge.id)).toEqual(['kept']);
    });
  });

  it('keeps writes that overlap a rejected duplicate vote', async () => {
    const vote = () =>
      PollService.castVote({
        pollId: POLL_ID,
        voterId: 'U1',
        optionId: OPTION_ID,
        workspaceSalt: 'invented-salt',
      });
    await vote();

    const attempts = 50;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const duplicateVote = expect(vote()).rejects.toThrow('already voted');
      for (let step = 0; step < attempt; step++) await Promise.resolve();
      await Promise.all([duplicateVote, writeNudge(`overlap-${attempt}`)]);
    }
    expect(await countNudges()).toBe(attempts);
  });

  describe('releasing the turn', () => {
    it('continues after a commit, an error and a timeout', async () => {
      await prisma.$transaction((tx) => tx.poll.findMany());
      await writeNudge('after-commit');

      await (await startFailingTransaction()).finished;
      await writeNudge('after-error');

      const expired = prisma.$transaction(
        async (tx) => {
          await tx.poll.findMany();
          await pause(60);
          await tx.poll.findMany();
        },
        { timeout: 20 }
      );
      await expect(expired).rejects.toMatchObject({ code: 'P2028' });
      await writeNudge('after-timeout');

      await prisma.$transaction([writeNudge('after-everything')]);
      expect(await countNudges()).toBe(4);
    });

    it('continues after a transaction gives up waiting for its turn', async () => {
      const { finished } = await startFailingTransaction();
      await expect(prisma.$transaction((tx) => tx.poll.findMany(), { maxWait: 5 })).rejects.toMatchObject(
        { code: 'P2028' }
      );
      await finished;
      await writeNudge('after-wait');
      expect(await countNudges()).toBe(1);
    });

    it('rolls back and continues when COMMIT fails', async () => {
      const directory = mkdtempSync(path.join(tmpdir(), 'pollito-guard-'));
      const adapter = createSqliteAdapter(`file:${directory}/commit.db`);
      const writer = await adapter.connect();
      const reader = await adapter.connect();
      const statement = (sql: string) => ({ sql, args: [], argTypes: [] });
      try {
        await writer.executeScript('PRAGMA busy_timeout = 0; CREATE TABLE items (id INTEGER);');
        const openRead = await reader.startTransaction();
        await openRead.queryRaw(statement('SELECT * FROM items'));

        const blocked = await writer.startTransaction();
        await blocked.executeRaw(statement('INSERT INTO items VALUES (1)'));
        await expect(blocked.executeRaw(statement('COMMIT'))).rejects.toThrow();
        await blocked.rollback();
        await openRead.executeRaw(statement('COMMIT'));
        await openRead.commit();

        const next = await writer.startTransaction();
        await next.executeRaw(statement('INSERT INTO items VALUES (2)'));
        await next.executeRaw(statement('COMMIT'));
        await next.commit();
        const stored = await reader.queryRaw(statement('SELECT id FROM items'));
        expect(stored.rows).toEqual([[2]]);
      } finally {
        await writer.dispose();
        await reader.dispose();
        rmSync(directory, { recursive: true });
      }
    });
  });

  describe('general client inside a transaction', () => {
    it.each<[string, () => unknown]>([
      ['model queries', () => prisma.poll.findMany()],
      ['raw SQL', () => prisma.$queryRaw`SELECT 1`],
      ['nested transactions', () => prisma.$transaction([])],
    ])('rejects %s at once', async (_name, misuse) => {
      const startedAt = Date.now();
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.poll.findMany();
          await misuse();
        })
      ).rejects.toThrow('was used inside a transaction');
      expect(Date.now() - startedAt).toBeLessThan(1000);
      await writeNudge('after-misuse');
    });

    it('leaves callers outside the transaction alone', async () => {
      const { finished } = await startFailingTransaction();
      await expect(prisma.poll.findMany()).resolves.toBeDefined();
      await finished;
    });
  });
});
