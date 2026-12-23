import { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import { resolveDatabaseUrl } from './databaseUrl.js';
import { rejectGeneralClientInsideTransactions, SerializedSqliteAdapter } from './transactionGuard.js';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Builds the SQLite adapter. Existing rows store dates as Unix milliseconds;
 * the adapter defaults to ISO 8601 text, which SQLite never orders or compares
 * correctly against those integers.
 */
export function createSqliteAdapter(databaseUrl: string): SerializedSqliteAdapter {
  return new SerializedSqliteAdapter(
    { url: resolveDatabaseUrl(databaseUrl) },
    { timestampFormat: 'unixepoch-ms' }
  );
}

export const prisma =
  globalForPrisma.prisma ??
  rejectGeneralClientInsideTransactions(
    new PrismaClient({
      adapter: createSqliteAdapter(env.DATABASE_URL),
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    })
  );

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export async function initSqlitePragmas(): Promise<void> {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
}

