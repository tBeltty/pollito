import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db/prisma.js';

const WORKSPACE_ID = 'T_LEGACY_DATES';
const LEGACY_EARLY = new Date('2026-06-15T11:59:59.999Z');
const NEW_MIDDLE = new Date('2026-06-15T12:00:00.000Z');
const LEGACY_LATE = new Date('2026-06-15T12:00:00.001Z');

/** Writes a poll the way Prisma 6 stored it: dates as integer Unix milliseconds. */
async function insertLegacyPoll(id: string, createdAt: Date): Promise<void> {
  const storedDate = createdAt.getTime();
  await prisma.$executeRaw`
    INSERT INTO polls (id, workspaceId, channelId, messageTs, creatorId, question, createdAt, closesAt)
    VALUES (${id}, ${WORKSPACE_ID}, 'C1', '1.1', 'U1', 'Legacy?', ${storedDate}, ${storedDate})`;
}

describe('dates written before Prisma 7', () => {
  beforeEach(async () => {
    await prisma.workspace.deleteMany({ where: { id: WORKSPACE_ID } });
    await prisma.workspace.create({
      data: { id: WORKSPACE_ID, teamName: 'Legacy', botToken: 'invented' },
    });
    await insertLegacyPoll('legacy-late', LEGACY_LATE);
    await insertLegacyPoll('legacy-early', LEGACY_EARLY);
    await prisma.poll.create({
      data: {
        id: 'new-middle',
        workspaceId: WORKSPACE_ID,
        channelId: 'C1',
        messageTs: '1.2',
        creatorId: 'U1',
        question: 'New?',
        createdAt: NEW_MIDDLE,
        closesAt: NEW_MIDDLE,
      },
    });
  });

  afterAll(async () => {
    await prisma.workspace.deleteMany({ where: { id: WORKSPACE_ID } });
  });

  it('reads old rows with millisecond precision', async () => {
    const poll = await prisma.poll.findUniqueOrThrow({ where: { id: 'legacy-early' } });
    expect(poll.createdAt).toEqual(LEGACY_EARLY);
  });

  it('stores new dates in the same format as old rows', async () => {
    const formats = await prisma.$queryRaw`
      SELECT DISTINCT typeof(createdAt) AS format FROM polls WHERE workspaceId = ${WORKSPACE_ID}`;
    expect(formats).toEqual([{ format: 'integer' }]);
  });

  it('orders and filters old and new rows together', async () => {
    const ordered = await prisma.poll.findMany({
      where: { workspaceId: WORKSPACE_ID },
      orderBy: { createdAt: 'asc' },
    });
    expect(ordered.map((poll) => poll.id)).toEqual(['legacy-early', 'new-middle', 'legacy-late']);

    const due = await prisma.poll.findMany({
      where: { workspaceId: WORKSPACE_ID, closesAt: { lte: NEW_MIDDLE } },
      orderBy: { closesAt: 'desc' },
    });
    expect(due.map((poll) => poll.id)).toEqual(['new-middle', 'legacy-early']);
  });
});
