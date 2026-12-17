import { createEnv, fail, horizon, isMain, loadConfig } from './config.js';

async function funded(address: string) {
  const response = await fetch(`${horizon}/accounts/${address}`, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Testnet Horizon returned HTTP ${response.status}`);
  return true;
}

export async function setup() {
  await createEnv();
  const config = await loadConfig();
  for (const [role, account] of [['buyer', config.buyer], ['seller', config.seller]] as const) {
    const address = account.publicKey();
    if (await funded(address)) {
      console.log(`Friendbot · ${role} already funded`);
      continue;
    }
    const response = await fetch(`https://friendbot.stellar.org/?addr=${address}`, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok && !await funded(address)) {
      throw new Error(`Friendbot could not fund ${role} (HTTP ${response.status})`);
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      if (await funded(address)) break;
      if (attempt === 9) throw new Error(`Friendbot funding for ${role} has yet to appear on Horizon`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    console.log(`Friendbot · ${role} funded on testnet`);
  }
  return config;
}

if (isMain(import.meta.url)) setup().catch(fail);
