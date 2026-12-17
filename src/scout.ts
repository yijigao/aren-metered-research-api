import { appendFile } from 'node:fs/promises';
import { Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { Challenge, Credential, PaymentRequest, Receipt } from 'mppx';
import { Mppx, stellar } from '@stellar/mpp/charge/client';
import { type Config, dataDir, fail, isMain, loadConfig, network, rpcUrl } from './config.js';
import { type ResearchPath, isResearchPath } from './research.js';
import { type ChainReceipt, realm } from './server.js';
import { Budget, openState } from './state.js';

export function validateQuote(challenge: Challenge.Challenge, path: ResearchPath, config: Config) {
  const request = challenge.request;
  const details = request.methodDetails as { network?: string; feePayer?: boolean; credentialTypes?: unknown } | undefined;
  if (challenge.method !== 'stellar' || challenge.intent !== 'charge' || challenge.realm !== realm
      || challenge.opaque !== PaymentRequest.serialize({ route: path }) || request.currency !== config.currency
      || request.recipient !== config.seller.publicKey() || details?.network !== network
      || details.feePayer === true || !Array.isArray(details.credentialTypes)
      || !details.credentialTypes.includes('transaction')) {
    throw new Error('Quote does not match the pinned seller, route, currency and testnet pull policy');
  }
  const expiry = Date.parse(challenge.expires ?? '');
  if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('Quote has expired');
  if (typeof request.amount !== 'string' || !/^\d{1,19}$/.test(request.amount)) {
    throw new Error('Quote amount must be an integer in base units');
  }
  return BigInt(request.amount);
}

export async function scout(config: Config, origin: string, path: ResearchPath, showQuote = false) {
  const url = new URL(path, origin);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('Scout requires the local Aren API');
  const requestOptions = { redirect: 'error' } as const;
  const quote = await fetch(url, { ...requestOptions, signal: AbortSignal.timeout(10_000) });
  if (quote.status !== 402) throw new Error(`Expected an unpaid 402, got HTTP ${quote.status}`);
  const [challenge, ...other] = Challenge.fromResponseList(quote);
  if (!challenge || other.length) throw new Error('Expected exactly one MPP quote');
  const amount = validateQuote(challenge, path, config);
  if (showQuote) console.log(`402 · ${path} · stellar/charge · ${amount} base units`);

  const db = openState('buyer.sqlite');
  const budget = new Budget(db);
  let reserved = false;
  let sentHash: string | undefined;
  try {
    budget.reserve(challenge.id, config.buyer.publicKey(), config.currency, amount, config.singleLimit, config.dailyLimit);
    reserved = true;
    const client = Mppx.create({ polyfill: false, methods: [stellar.charge({ keypair: config.buyer, mode: 'pull', rpcUrl })] });
    const authorization = await client.createCredential(quote);
    await quote.arrayBuffer();
    const { payload } = Credential.deserialize<{ type: string; transaction: string }>(authorization);
    if (payload.type !== 'transaction') throw new Error('Expected a signed Stellar pull transaction');
    const tx = TransactionBuilder.fromXDR(payload.transaction, Networks.TESTNET);
    if (!(tx instanceof Transaction)) throw new Error('Unexpected signed envelope');
    const hash = tx.hash().toString('hex');
    budget.markSubmitted(challenge.id, hash);
    sentHash = hash;

    const paid = await fetch(url, {
      ...requestOptions, headers: { authorization }, signal: AbortSignal.timeout(90_000),
    });
    if (!paid.ok) {
      let detail = '';
      try {
        const problem = await paid.json() as { detail?: string };
        if (typeof problem.detail === 'string') detail = ` (${problem.detail.slice(0, 300)})`;
      } catch {
        // A non-JSON payment failure still retains the reservation.
      }
      throw new Error(`Paid request returned HTTP ${paid.status}${detail}`);
    }
    const header = Receipt.fromResponse(paid);
    const result = await paid.json() as { brief: { dataset: string; opportunities: unknown[] }; receipt: ChainReceipt };
    const receipt = result.receipt;
    if (header.method !== 'stellar' || header.reference !== hash || receipt.txHash !== hash
        || receipt.network !== network || receipt.currency !== config.currency
        || receipt.recipient !== config.seller.publicKey() || receipt.payer !== config.buyer.publicKey()) {
      throw new Error('MPP header and API receipt must match the signed transaction and quote');
    }
    budget.settle(challenge.id);
    await appendFile(dataDir + 'buyer-receipts.jsonl', JSON.stringify({ route: path, ...receipt }) + '\n', { mode: 0o600 });
    return result;
  } catch (error) {
    if (sentHash) {
      const reason = error instanceof Error ? error.message : 'Unknown payment error';
      throw new Error(`${reason}. Reservation retained for ${sentHash}`);
    }
    if (reserved) budget.releaseUnsigned(challenge.id);
    throw error;
  } finally {
    db.close();
  }
}

if (isMain(import.meta.url)) {
  (async () => {
    const config = await loadConfig();
    const path = process.argv[2] || '/research/opportunities';
    if (!isResearchPath(path)) throw new Error('Use /research/opportunities or /research/priority');
    console.log(JSON.stringify(await scout(config, `http://127.0.0.1:${config.port}`, path, true), null, 2));
  })().catch(fail);
}
