import { createServer } from 'node:http';
import { once } from 'node:events';
import { Address, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { Credential, Receipt } from 'mppx';
import { Mppx, stellar } from '@stellar/mpp/charge/server';
import { type Config, explorer, fail, isMain, loadConfig, network, rpcUrl } from './config.js';
import { type ResearchPath, isResearchPath, routes } from './research.js';
import { openState, replayStore } from './state.js';

export const realm = 'aren-research';

export type ChainReceipt = {
  protocol: 'mpp';
  intent: 'charge';
  network: typeof network;
  txHash: string;
  explorer: string;
  settledAt: string;
  payer: string;
  recipient: string;
  currency: string;
  symbol: string;
  amount: string;
};

export async function startServer(config: Config, port = config.port) {
  const db = openState('seller.sqlite');
  db.exec(`CREATE TABLE IF NOT EXISTS sales (
    hash TEXT PRIMARY KEY, route TEXT NOT NULL, currency TEXT NOT NULL, receipt TEXT NOT NULL
  )`);
  const recipient = config.seller.publicKey();
  const mpp = Mppx.create({
    realm,
    secretKey: config.mppSecret,
    methods: [stellar.charge({ recipient, currency: config.currency, network, rpcUrl, store: replayStore(db) })],
  });
  const charge = (path: ResearchPath) => mpp.charge({
    amount: routes[path].price,
    description: routes[path].description,
    meta: { route: path },
  });
  const routeCharges = {
    '/research/opportunities': charge('/research/opportunities'),
    '/research/priority': charge('/research/priority'),
  };

  async function handle(request: Request) {
    const path = new URL(request.url).pathname;
    if (request.method !== 'GET') return Response.json({ error: 'Method not allowed' }, { status: 405 });
    if (path === '/health') return Response.json({ status: 'ok', network, currency: config.currency });
    if (path === '/sales') {
      const rows = db.prepare('SELECT route, receipt FROM sales WHERE currency = ? ORDER BY rowid DESC LIMIT 100').all(config.currency);
      return Response.json({ sales: rows.map(row => ({ route: row.route, ...JSON.parse(String(row.receipt)) })) });
    }
    if (!isResearchPath(path)) return Response.json({ error: 'Unknown route' }, { status: 404 });

    // This API accepts pull credentials. Caller attribution comes from the verified SAC invocation.
    const authorization = request.headers.get('authorization');
    let payer: string | undefined;
    if (authorization) {
      try {
        const { payload } = Credential.deserialize<{ type: string; transaction?: string }>(authorization);
        if (payload.type !== 'transaction' || !payload.transaction) throw new Error('Expected a pull credential');
        const tx = TransactionBuilder.fromXDR(payload.transaction, Networks.TESTNET);
        if (!(tx instanceof Transaction)) throw new Error('Expected a transaction envelope');
        const op = tx.operations[0];
        if (op?.type !== 'invokeHostFunction') throw new Error('Expected a SAC transfer');
        payer = Address.fromScVal(op.func.invokeContract().args()[0]).toString();
      } catch {
        return routeCharges[path](new Request(request.url)).then(result =>
          result.status === 402 ? result.challenge : Response.error());
      }
    }
    const result = await routeCharges[path](request);
    if (result.status === 402) return result.challenge;
    if (!payer) throw new Error('Missing payer after payment verification');

    const header = result.withReceipt(new Response()).headers.get('Payment-Receipt');
    if (!header) throw new Error('Missing MPP receipt');
    const payment = Receipt.deserialize(header);
    const txHash = payment.reference;
    if (!/^[a-f0-9]{64}$/.test(txHash)) throw new Error('Invalid settlement hash');
    const route = routes[path];
    const receipt: ChainReceipt = {
      protocol: 'mpp', intent: 'charge', network, txHash, explorer: explorer(txHash),
      settledAt: payment.timestamp, payer, recipient, currency: config.currency,
      symbol: config.symbol, amount: route.price,
    };
    db.prepare('INSERT INTO sales VALUES (?, ?, ?, ?)').run(txHash, path, config.currency, JSON.stringify(receipt));
    return Response.json({
      brief: { schemaVersion: 1, dataset: 'synthetic', opportunities: route.opportunities },
      receipt,
    }, { headers: { 'Payment-Receipt': header } });
  }

  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL('http://127.0.0.1');
      const target = incoming.url ?? '/';
      if (!target.startsWith('/') || target.startsWith('//')) {
        outgoing.writeHead(400).end();
        return;
      }
      const request = new Request(url.origin + target, {
        method: incoming.method,
        headers: incoming.headers as Record<string, string>,
      });
      const response = await handle(request);
      const body = await response.text();
      response.headers.forEach((value, key) => outgoing.setHeader(key, value));
      outgoing.setHeader('Cache-Control', 'no-store');
      outgoing.writeHead(response.status).end(body);
    } catch {
      outgoing.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ error: 'The API could not complete the request' }));
    }
  });
  server.once('close', () => db.close());
  server.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (error) {
    db.close();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing server address');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

if (isMain(import.meta.url)) {
  loadConfig().then(config => startServer(config))
    .then(({ origin }) => console.log(`Aren API · ${origin}`))
    .catch(fail);
}
