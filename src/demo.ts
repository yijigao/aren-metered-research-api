import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fail, horizon, units } from './config.js';
import { scout } from './scout.js';
import { type ChainReceipt, startServer } from './server.js';
import { setup } from './setup.js';
import { BudgetError } from './state.js';

async function confirmOnHorizon(receipt: ChainReceipt) {
  const url = `${horizon}/transactions/${receipt.txHash}`;
  for (let attempt = 0; attempt < 15; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (response.ok) {
      const tx = await response.json() as { hash: string; successful: boolean; ledger: number; created_at: string };
      assert.equal(tx.hash, receipt.txHash);
      assert.equal(tx.successful, true);
      return { ledger: tx.ledger, timestamp: tx.created_at, url };
    }
    if (response.status !== 404) throw new Error(`Horizon returned HTTP ${response.status}`);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`Horizon has yet to index ${receipt.txHash}`);
}

async function demo() {
  const config = await setup();
  const { server, origin } = await startServer(config, 0);
  try {
    const health = await fetch(origin + '/health');
    assert.equal(health.status, 200);
    console.log(`200 · free health · stellar:testnet · ${config.symbol} · ${config.currency}`);
    await assert.rejects(
      scout({ ...config, singleLimit: units('0.01') }, origin, '/research/opportunities', true),
      (error: unknown) => error instanceof BudgetError && error.message.includes('Per-request'),
    );
    await assert.rejects(
      scout({ ...config, dailyLimit: units('0.01') }, origin, '/research/opportunities'),
      (error: unknown) => error instanceof BudgetError && error.message.includes('daily'),
    );
    console.log('Scout refused both over-budget quotes before signing');

    const receipts = [];
    for (const path of ['/research/opportunities', '/research/priority'] as const) {
      const { brief, receipt } = await scout(config, origin, path, true);
      assert.equal(brief.dataset, 'synthetic');
      assert.ok(brief.opportunities.length);
      assert.equal(receipt.amount, path === '/research/opportunities' ? '0.02' : '0.04');
      const confirmed = await confirmOnHorizon(receipt);
      receipts.push({ path, ...receipt, ...confirmed });
      console.log(`200 · ${path} · ${brief.opportunities.length} opportunities · ledger ${confirmed.ledger}\n${receipt.explorer}`);
    }
    const sales = await fetch(origin + '/sales').then(response => response.json()) as { sales: ChainReceipt[] };
    assert.ok(receipts.every(receipt => sales.sales.some(sale => sale.txHash === receipt.txHash)));
    console.log('Demo passed · both receipts confirmed by Horizon and listed in seller sales');
    console.log(JSON.stringify(receipts, null, 2));
  } finally {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
}

demo().catch(fail);
