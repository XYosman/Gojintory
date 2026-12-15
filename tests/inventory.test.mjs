import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { addVariant, formatPesos, prepareInventory, readInventory, recordSale, restock, updateVariant } from '../src/inventory.ts';

test('formats the empty inventory and large totals without losing a peso', () => {
  assert.equal(formatPesos(0n), '$\u00a00');
  assert.equal(formatPesos(30000), '$\u00a030.000');
  assert.equal(formatPesos(9007199254740993n), '$\u00a09.007.199.254.740.993');
});

// Runs the application's SQL against SQLite without loading the Android bridge.
function openDatabase(path) {
  const sqlite = new DatabaseSync(path);
  const db = {
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...args) => {
      const result = sqlite.prepare(sql).run(...args);
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowid };
    },
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    async withExclusiveTransactionAsync(work) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        await work(db);
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => sqlite.close(),
  };
  return db;
}

test('sales deduct only the chosen variant and stock survives a restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'goji-test-'));
  const path = join(directory, 'test.db');
  let db = openDatabase(path);
  try {
    await prepareInventory(db);
    await addVariant(db, { product: 'Camiseta', name: 'M', quantity: '8', price: '30000' });
    let snapshot = await readInventory(db);
    await addVariant(db, { productId: snapshot.products[0].id, product: '', name: 'S', quantity: '2', price: '35000' });
    snapshot = await readInventory(db);
    const [medium, small] = snapshot.variants;
    await recordSale(db, medium.id, '3');
    assert.equal((await readInventory(db)).variants[0].quantity * medium.price, 150000);
    await assert.rejects(recordSale(db, medium.id, '6'), /suficientes/);
    await assert.rejects(recordSale(db, medium.id, '1.5'), /entero/);
    await db.execAsync(`CREATE TEMP TRIGGER reject_sale BEFORE INSERT ON sales
      BEGIN SELECT RAISE(ABORT, 'Error al guardar la venta'); END;`);
    await assert.rejects(recordSale(db, medium.id, '1'), /Error al guardar/);
    assert.equal((await readInventory(db)).variants[0].quantity, 5);
    await db.execAsync('DROP TRIGGER reject_sale');
    await recordSale(db, medium.id, '5');
    db.close();
    db = openDatabase(path);
    await prepareInventory(db);
    snapshot = await readInventory(db);
    assert.deepEqual(snapshot.variants.map(({ id, quantity }) => [id, quantity]), [[medium.id, 0], [small.id, 2]]);
    assert.deepEqual(snapshot.sales.map(({ quantity, price }) => [quantity, price]), [[5, 30000], [3, 30000]]);
    await restock(db, medium.id, '4');
    await updateVariant(db, medium.id, { name: 'Mediana', price: '32000' });
    snapshot = await readInventory(db);
    assert.equal(snapshot.variants[0].quantity, 4);
    assert.equal(snapshot.sales[0].price, 30000);
    assert.equal(snapshot.sales[0].variant, 'M');
  } finally {
    db.close();
    unlinkSync(path);
    rmdirSync(directory);
  }
});
