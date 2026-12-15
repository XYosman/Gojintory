import type { SQLiteDatabase } from 'expo-sqlite';

export type Product = { id: number; name: string };
export type Variant = {
  id: number;
  productId: number;
  product: string;
  name: string;
  quantity: number;
  price: number;
};
export type Sale = {
  id: number;
  product: string;
  variant: string;
  quantity: number;
  price: number;
  createdAt: number;
};

const maxQuantity = 999_999;
const maxPrice = 999_999_999;

export function formatPesos(value: number | bigint) {
  // Hermes Intl cannot format BigInt. Group the whole pesos without converting to Number.
  return `$\u00a0${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export async function prepareInventory(db: SQLiteDatabase) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE
    );
    CREATE TABLE IF NOT EXISTS variants (
      id INTEGER PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      name TEXT NOT NULL COLLATE NOCASE,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 0 AND ${maxQuantity}),
      price INTEGER NOT NULL CHECK(price BETWEEN 0 AND ${maxPrice}),
      UNIQUE(product_id, name)
    );
    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY,
      product TEXT NOT NULL,
      variant TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      price INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
}

export async function readInventory(db: SQLiteDatabase) {
  const [products, variants, sales] = await Promise.all([
    db.getAllAsync<Product>('SELECT id, name FROM products ORDER BY name, id'),
    db.getAllAsync<Variant>(`SELECT v.id, v.product_id AS productId, p.name AS product,
      v.name, v.quantity, v.price FROM variants AS v JOIN products AS p ON p.id = v.product_id
      ORDER BY p.name, p.id, v.name, v.id`),
    db.getAllAsync<Sale>(`SELECT id, product, variant, quantity, price, created_at AS createdAt
      FROM sales ORDER BY id DESC`),
  ]);
  return { products, variants, sales };
}

function label(input: string, field: string) {
  const clean = input.trim().normalize('NFC');
  if (!clean || clean.length > 100) throw new Error(`Escribe ${field} de 1 a 100 caracteres.`);
  return clean;
}

function integer(input: string, field: string, min: number, max: number) {
  const clean = input.trim();
  const value = Number(clean);
  if (!/^\d+$/.test(clean) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${field} debe ser un número entero entre ${min} y ${max.toLocaleString('es-CO')}.`);
  }
  return value;
}

export async function addVariant(db: SQLiteDatabase, input: {
  productId?: number; product: string; name: string; quantity: string; price: string;
}) {
  const name = label(input.name, 'un nombre de versión');
  const quantity = integer(input.quantity, 'La cantidad', 0, maxQuantity);
  const price = integer(input.price, 'El precio unitario en pesos', 0, maxPrice);

  await db.withExclusiveTransactionAsync(async (transaction) => {
    let productId = input.productId;
    if (productId === undefined) {
      const product = label(input.product, 'un nombre de producto');
      const result = await transaction.runAsync('INSERT INTO products (name) VALUES (?) ON CONFLICT(name) DO NOTHING', product);
      if (!result.changes) throw new Error('Ya existe un producto con ese nombre. Selecciónalo para añadir otra versión.');
      productId = result.lastInsertRowId;
    }
    const existing = await transaction.getFirstAsync('SELECT id FROM products WHERE id = ?', productId);
    if (!existing) throw new Error('El producto ya no está disponible.');
    const result = await transaction.runAsync(`INSERT INTO variants (product_id, name, quantity, price)
      VALUES (?, ?, ?, ?) ON CONFLICT(product_id, name) DO NOTHING`, productId, name, quantity, price);
    if (!result.changes) throw new Error('Ese producto ya tiene una versión con este nombre.');
  });
}

export async function updateVariant(db: SQLiteDatabase, id: number, input: { name: string; price: string }) {
  const name = label(input.name, 'un nombre de versión');
  const price = integer(input.price, 'El precio unitario en pesos', 0, maxPrice);
  const result = await db.runAsync('UPDATE OR IGNORE variants SET name = ?, price = ? WHERE id = ?', name, price, id);
  if (!result.changes) throw new Error('Revisa si ya hay una versión con ese nombre.');
}

export async function renameProduct(db: SQLiteDatabase, id: number, input: string) {
  const name = label(input, 'un nombre de producto');
  const result = await db.runAsync('UPDATE OR IGNORE products SET name = ? WHERE id = ?', name, id);
  if (!result.changes) throw new Error('Revisa si ya hay un producto con ese nombre.');
}

export async function restock(db: SQLiteDatabase, id: number, input: string) {
  const quantity = integer(input, 'La reposición', 1, maxQuantity);
  const result = await db.runAsync('UPDATE variants SET quantity = quantity + ? WHERE id = ? AND quantity <= ?',
    quantity, id, maxQuantity - quantity);
  if (!result.changes) throw new Error('No se pudo reponer esa cantidad. Revisa las unidades de la versión.');
}

export async function recordSale(db: SQLiteDatabase, id: number, input: string) {
  const quantity = integer(input, 'La cantidad vendida', 1, maxQuantity);
  await db.withExclusiveTransactionAsync(async (transaction) => {
    const result = await transaction.runAsync('UPDATE variants SET quantity = quantity - ? WHERE id = ? AND quantity >= ?',
      quantity, id, quantity);
    if (!result.changes) throw new Error('No hay suficientes unidades para registrar esta venta.');
    await transaction.runAsync(`INSERT INTO sales (product, variant, quantity, price, created_at)
      SELECT p.name, v.name, ?, v.price, ? FROM variants AS v JOIN products AS p ON p.id = v.product_id WHERE v.id = ?`,
      quantity, Date.now(), id);
  });
}
