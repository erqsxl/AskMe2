import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { PRODUCTS } from '../src/app/(frontend)/catalog-data.ts'

export const databasePath = fileURLToPath(new URL('./askme.db', import.meta.url))

export function openCatalog(path = databasePath) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS branches (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS offers (
        product_id INTEGER NOT NULL REFERENCES products(id),
        branch_id INTEGER NOT NULL REFERENCES branches(id),
        price_kzt INTEGER NOT NULL CHECK (price_kzt BETWEEN 0 AND 1000000),
        in_stock INTEGER NOT NULL CHECK (in_stock IN (0, 1)),
        PRIMARY KEY (product_id, branch_id)
      ) STRICT;

      BEGIN;
      INSERT OR IGNORE INTO products (id, name) VALUES
        (1, 'Молоко 1 л'), (2, 'Хлеб белый'), (3, 'Средство для посуды');
      INSERT OR IGNORE INTO branches VALUES
        (1, 'Magnum', 'Учебный филиал №1'), (2, 'Small', 'Учебный филиал №2');
      INSERT OR IGNORE INTO offers VALUES
        (1, 1, 490, 1), (1, 2, 530, 1),
        (2, 1, 180, 1), (2, 2, 200, 0),
        (3, 1, 590, 1), (3, 2, 620, 1);
    `)
    const columns = new Set(db.prepare('PRAGMA table_info(products)').all().map(column => column.name))
    if (!columns.has('description')) db.exec('ALTER TABLE products ADD COLUMN description TEXT')
    if (!columns.has('image_url')) db.exec('ALTER TABLE products ADD COLUMN image_url TEXT')
    if (!columns.has('category')) db.exec('ALTER TABLE products ADD COLUMN category TEXT')

    const insertProduct = db.prepare('INSERT OR IGNORE INTO products (id, name) VALUES (?, ?)')
    const fillDetails = db.prepare(`
      UPDATE products SET description = COALESCE(description, ?),
        image_url = COALESCE(image_url, ?), category = COALESCE(category, ?)
      WHERE id = ?
    `)
    const insertOffer = db.prepare(`
      INSERT OR IGNORE INTO offers (product_id, branch_id, price_kzt, in_stock) VALUES (?, ?, ?, 1)
    `)
    for (const product of PRODUCTS) {
      // Keep the original three SQLite IDs, including ID 3 for dish soap.
      const id = product.id === '10' ? 3 : product.id === '3' ? 103 : Number(product.id)
      insertProduct.run(id, product.name)
      fillDetails.run(product.description, product.image, product.category, id)
      for (const { chainId } of product.storeAvailability) {
        const branchId = chainId === 'magnum' ? 1 : chainId === 'small' ? 2 : null
        if (branchId !== null) insertOffer.run(id, branchId, product.price)
      }
    }
    db.exec('COMMIT')
  } catch (error) {
    db.close()
    throw error
  }

  const products = db.prepare(`
    SELECT id, name, COALESCE(description, '') AS description,
      COALESCE(image_url, '') AS image, COALESCE(category, 'other') AS category
    FROM products
    ORDER BY id
  `)
  const offers = db.prepare(`
    SELECT b.id AS branchId, b.name, b.address, o.price_kzt AS price, o.in_stock AS inStock
    FROM offers o
    JOIN branches b ON b.id = o.branch_id
    WHERE o.product_id = ?
    ORDER BY o.price_kzt, b.id
  `)
  const update = db.prepare(`
    UPDATE offers SET price_kzt = ?, in_stock = ?
    WHERE product_id = ? AND branch_id = ?
  `)

  return {
    listProducts: () => products.all(),
    listOffers: productId => offers.all(productId),
    saveOffer: ({ productId, branchId, price, inStock }) => update.run(price, inStock, productId, branchId).changes === 1,
    close: () => db.close(),
  }
}
