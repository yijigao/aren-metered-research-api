import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Store } from 'mppx';
import { dataDir, decimal } from './config.js';

export class BudgetError extends Error {}

export function openState(filename: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dataDir + filename);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  return db;
}

function atomic<T>(db: DatabaseSync, change: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = change();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function replayStore(db: DatabaseSync): Store.AtomicStore {
  db.exec('CREATE TABLE IF NOT EXISTS mpp (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const get = db.prepare('SELECT value FROM mpp WHERE key = ?');
  const set = db.prepare('INSERT OR REPLACE INTO mpp VALUES (?, ?)');
  const del = db.prepare('DELETE FROM mpp WHERE key = ?');
  const read = (key: string): unknown => {
    const row = get.get(key);
    return row ? JSON.parse(String(row.value)) : null;
  };
  return {
    async get(key) { return read(key); },
    async put(key, value) { set.run(key, JSON.stringify(value)); },
    async delete(key) { del.run(key); },
    async update(key, update) {
      return atomic(db, () => {
        const change = update(read(key));
        if (change.op === 'set') set.run(key, JSON.stringify(change.value));
        if (change.op === 'delete') del.run(key);
        return change.result;
      });
    },
  };
}

export class Budget {
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS spending (
      id TEXT PRIMARY KEY, wallet TEXT NOT NULL, currency TEXT NOT NULL,
      day TEXT NOT NULL, amount INTEGER NOT NULL, hash TEXT, settled INTEGER NOT NULL DEFAULT 0
    )`);
  }

  reserve(id: string, wallet: string, currency: string, amount: bigint, single: bigint, daily: bigint, now = new Date()) {
    if (amount <= 0n || amount > single) {
      throw new BudgetError(`Per-request budget refusal: quote ${decimal(amount)}, cap ${decimal(single)}`);
    }
    const day = now.toISOString().slice(0, 10);
    atomic(this.db, () => {
      const sum = this.db.prepare(`
        SELECT coalesce(sum(amount), 0) AS used FROM spending WHERE wallet = ? AND currency = ? AND day = ?
      `);
      sum.setReadBigInts(true);
      const used = sum.get(wallet, currency, day)!.used as bigint;
      if (used + amount > daily) {
        throw new BudgetError(`UTC daily budget refusal: quote ${decimal(amount)}, used/reserved ${decimal(used)}, cap ${decimal(daily)}`);
      }
      this.db.prepare('INSERT INTO spending (id, wallet, currency, day, amount) VALUES (?, ?, ?, ?, ?)')
        .run(id, wallet, currency, day, amount);
    });
  }

  markSubmitted(id: string, hash: string) {
    this.db.prepare('UPDATE spending SET hash = ? WHERE id = ?').run(hash, id);
  }

  releaseUnsigned(id: string) {
    this.db.prepare('DELETE FROM spending WHERE id = ? AND hash IS NULL').run(id);
  }

  settle(id: string) {
    this.db.prepare('UPDATE spending SET settled = 1 WHERE id = ?').run(id);
  }
}
