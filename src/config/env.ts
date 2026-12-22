import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().transform(Number).prefault('3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  APP_SECRET_SALT: z.string().min(16, 'APP_SECRET_SALT must be at least 16 characters'),
  SLACK_SIGNING_SECRET: z.string().min(1, 'SLACK_SIGNING_SECRET is required'),
  SLACK_BOT_TOKEN: z.string().min(1, 'SLACK_BOT_TOKEN is required'),
  SLACK_APP_TOKEN: z.string().optional(),
  SLACK_SOCKET_MODE: z.string().optional().transform((v) => v === 'true'),
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  SLACK_STATE_SECRET: z.string().optional(),
});

export const env = envSchema.parse(process.env);
