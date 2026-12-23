import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import { resolveDatabaseUrl } from './databaseUrl.js';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Builds the SQLite adapter. Existing rows store dates as Unix milliseconds;
 * the adapter defaults to ISO 8601 text, which SQLite never orders or compares
 * correctly against those integers.
 */
export function createSqliteAdapter(databaseUrl: string): PrismaBetterSqlite3 {
  return new PrismaBetterSqlite3(
    { url: resolveDatabaseUrl(databaseUrl) },
    { timestampFormat: 'unixepoch-ms' }
  );
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: createSqliteAdapter(env.DATABASE_URL),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export async function initSqlitePragmas(): Promise<void> {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
}

