import { existsSync } from 'node:fs';

/** Loads .env when present. Variables already set in the environment (e.g. CI) are kept. */
export function loadDotEnv(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}
