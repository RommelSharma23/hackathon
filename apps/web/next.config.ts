import type { NextConfig } from 'next';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The single .env lives at the repo root; Next only reads apps/web/.env* on its own.
const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) {
  for (const line of readFileSync(rootEnv, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[1] && process.env[m[1]] === undefined) process.env[m[1]] = m[2] ?? '';
  }
}

const config: NextConfig = {
  transpilePackages: ['@mailqa/rules-engine', '@mailqa/job-logic'],
  experimental: { serverActions: { bodySizeLimit: '10mb' } },
};

export default config;
