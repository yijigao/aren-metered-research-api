import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Keypair } from '@stellar/stellar-sdk';
import { XLM_SAC_TESTNET } from '@stellar/mpp';
import { Challenge } from 'mppx';
import { type Config, network, units } from '../src/config.js';
import { validateQuote } from '../src/scout.js';
import { realm } from '../src/server.js';
import { Budget, BudgetError, replayStore } from '../src/state.js';

test('budget includes pending payments, releases unsigned payments, and resets on the UTC day boundary', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const budget = new Budget(db);
    const prices = [units('0.05'), units('0.06')] as const;
    const now = new Date('2026-12-17T23:59:59Z');
    const reserve = (id: string, amount: string, day = now) =>
      budget.reserve(id, 'buyer', 'XLM', units(amount), ...prices, day);
    assert.throws(() => reserve('too-high', '0.0500001'), BudgetError);
    assert.throws(() => reserve('zero', '0'), BudgetError);
    reserve('first', '0.02');
    budget.markSubmitted('first', 'pending-hash');
    budget.releaseUnsigned('first');
    assert.throws(() => reserve('over-day', '0.05'), /UTC daily/);
    reserve('unsigned', '0.04');
    budget.releaseUnsigned('unsigned');
    reserve('second', '0.04');
    budget.settle('second');
    assert.throws(() => reserve('after-cap', '0.0000001'), /UTC daily/);
    reserve('new-day', '0.05', new Date('2026-12-18T00:00:00Z'));
  } finally {
    db.close();
  }
});

test('scout rejects altered quotes before credential creation', () => {
  const seller = Keypair.random();
  const config = { currency: XLM_SAC_TESTNET, seller } as Config;
  const path = '/research/opportunities' as const;
  const request = {
    currency: config.currency, recipient: seller.publicKey(), amount: '200000',
    methodDetails: { network, credentialTypes: ['transaction'] },
  };
  const make = (candidate = request, route: string = path) => Challenge.from({
    secretKey: 'ephemeral-test-secret',
    method: 'stellar', intent: 'charge', realm, request: candidate, meta: { route },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
  const wire = Challenge.deserialize(Challenge.serialize(make()));
  assert.equal(validateQuote(wire, path, config), 200_000n);
  assert.throws(() => validateQuote(make(request, '/research/priority'), path, config), /pinned/);
  assert.throws(() => validateQuote(make({ ...request, recipient: Keypair.random().publicKey() }), path, config), /pinned/);
  assert.throws(() => validateQuote(make({ ...request, currency: 'OTHER' }), path, config), /pinned/);
  assert.throws(() => validateQuote(make({
    ...request, methodDetails: { ...request.methodDetails, network: 'stellar:pubnet' as typeof network },
  }), path, config), /pinned/);
  assert.throws(() => validateQuote(make({ ...request, amount: '0.02' }), path, config), /base units/);
});

test('only one MPP store update claims a payment key', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const store = replayStore(db);
    const claim = () => store.update('key', value => value === null
      ? { op: 'set', value: 'claimed', result: true }
      : { op: 'noop', result: false });
    assert.deepEqual(await Promise.all([claim(), claim()]), [true, false]);
    assert.equal(await replayStore(db).get('key'), 'claimed');
  } finally {
    db.close();
  }
});
