import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { XLM_SAC_TESTNET } from '@stellar/mpp';

// Stellar SDK loads Axios through CommonJS. Use Node's proxy-aware fetch
// when its environment proxy is enabled, avoiding a second proxy layer.
if (process.env.NODE_USE_ENV_PROXY === '1' || process.execArgv.includes('--use-env-proxy')) {
  const require = createRequire(import.meta.url);
  const axios: { defaults: { adapter: string } } = require('axios');
  axios.defaults.adapter = 'fetch';
}

export const rpcUrl = 'https://rpc.ankr.com/stellar_testnet_soroban';
export const network = 'stellar:testnet' as const;
export const horizon = 'https://horizon-testnet.stellar.org';
export const explorer = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
export const dataDir = fileURLToPath(new URL('../../data/', import.meta.url));

export async function createEnv() {
  const entries = [
    `BUYER_SECRET=${Keypair.random().secret()}`,
    `SELLER_SECRET=${Keypair.random().secret()}`,
    `MPP_SECRET=${randomBytes(32).toString('hex')}`,
  ];
  try {
    await writeFile(envPath, entries.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  await chmod(envPath, 0o600);
}

export function units(amount: string): bigint {
  if (!/^\d{1,12}(?:\.\d{1,7})?$/.test(amount)) throw new Error('Invalid token amount (up to seven decimals)');
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, '0'));
}

export function decimal(amount: bigint): string {
  return `${amount / 10_000_000n}.${String(amount % 10_000_000n).padStart(7, '0')}`;
}

function keypair(secret: string | undefined, name: string) {
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) throw new Error(`Set a valid testnet ${name} in .env`);
  return Keypair.fromSecret(secret);
}

export async function loadConfig() {
  const env = parseEnv(await readFile(envPath, 'utf8'));
  const buyer = keypair(env.BUYER_SECRET, 'BUYER_SECRET');
  const seller = keypair(env.SELLER_SECRET, 'SELLER_SECRET');
  if (buyer.publicKey() === seller.publicKey()) throw new Error('Use separate buyer and seller testnet accounts');
  if (!env.MPP_SECRET || env.MPP_SECRET.length < 32) throw new Error('Set MPP_SECRET in .env (at least 32 characters)');
  const currency = env.CURRENCY_CONTRACT || XLM_SAC_TESTNET;
  const symbol = env.CURRENCY_SYMBOL || (currency === XLM_SAC_TESTNET ? 'XLM' : '');
  if (!StrKey.isValidContract(currency) || !/^[A-Z0-9]{1,12}$/.test(symbol)) throw new Error('Invalid currency settings');
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const singleLimit = units(env.SCOUT_SINGLE_LIMIT || '0.05');
  const dailyLimit = units(env.SCOUT_DAILY_LIMIT || '0.60');
  if (singleLimit > units('0.05')) throw new Error('Scout single limit exceeds the demo cap of 0.05');
  return { buyer, seller, mppSecret: env.MPP_SECRET, currency, symbol, port, singleLimit, dailyLimit };
}

export type Config = Awaited<ReturnType<typeof loadConfig>>;

export function isMain(url: string) {
  return Boolean(process.argv[1] && fileURLToPath(url) === process.argv[1]);
}

export function fail(error: unknown) {
  const message = error instanceof Error ? error.message : 'Unexpected error';
  console.error(message.replace(/\bS[A-Z2-7]{55}\b/g, '[redacted]'));
  process.exitCode = 1;
}
