import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { openCatalog } from './database.mjs'
import { createCatalogHandler } from './server.mjs'
import { readLocalCatalog } from '../src/app/(frontend)/local-catalog.ts'

async function call(handler, url, fields) {
  const request = Object.assign(Readable.from(fields ? [Buffer.from(new URLSearchParams(fields).toString())] : []), {
    url,
    method: fields ? 'POST' : 'GET',
    headers: { host: '127.0.0.1:3100', ...(fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
  })
  const result = {}
  await handler(request, {
    writeHead(status, headers) { Object.assign(result, { status, headers }) },
    end(body) { result.body = body },
  })
  return result
}

test('catalog reads SQLite offers; editor validates and persists a single branch update', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'askme-sqlite-'))
  const path = join(dir, 'askme.db')
  const catalog = openCatalog(path)
  try {
    const handler = createCatalogHandler(catalog, 'demo-token')
    assert.match((await call(handler, '/')).body, /490 ₸/)
    assert.match((await call(handler, '/edit')).body, /value="demo-token"/)
    assert.equal((await call(handler, '/edit', { token: 'wrong' })).status, 403)
    const fields = { token: 'demo-token', productId: '1', branchId: '1', price: '-1', inStock: '1' }
    assert.equal((await call(handler, '/edit', fields)).status, 400)
    const saved = await call(handler, '/edit', { ...fields, price: '450', inStock: '0' })
    assert.equal(saved.status, 303)
    assert.match((await call(handler, saved.headers.Location)).body, /сохранено в SQLite/)
    const refreshed = await call(handler, '/')
    assert.match(refreshed.body, /450 ₸/)
    assert.match(refreshed.body, /530 ₸/)
    const readFromApi = () => readLocalCatalog(async (url, options) => {
      assert.equal(options.cache, 'no-store')
      const reply = await call(handler, new URL(url).pathname)
      return new Response(reply.body, { status: reply.status, headers: reply.headers })
    })
    const products = await readFromApi()
    assert.equal(products.length, 14)
    assert.equal(new Set(products.map(product => product.image)).size, 14)
    assert.ok(products.every(product => product.image.startsWith('https://images.unsplash.com/') && product.description && product.category !== 'other'))
    assert.ok(products.some(product => product.name.startsWith('Яйца')))
    const milk = products.find(product => product.id === 'sqlite-1')
    assert.equal(milk.price, 530)
    assert.equal(milk.offers[0].price, 450)
    const update = await call(handler, '/edit', { ...fields, price: '450', inStock: '1' })
    assert.equal(update.status, 303)
    assert.equal((await readFromApi())[0].price, 450)
    const reopened = openCatalog(path)
    try {
      assert.deepEqual(reopened.listOffers(1).map(offer => [offer.branchId, offer.price, offer.inStock]), [[1, 450, 1], [2, 530, 1]])
    } finally {
      reopened.close()
    }
  } finally {
    catalog.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('expands an existing SQLite database without overwriting edits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'askme-existing-sqlite-'))
  const path = join(dir, 'askme.db')
  try {
    const previous = new DatabaseSync(path)
    try {
      previous.exec(`
        CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
        CREATE TABLE branches (id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL) STRICT;
        CREATE TABLE offers (
          product_id INTEGER NOT NULL REFERENCES products(id),
          branch_id INTEGER NOT NULL REFERENCES branches(id),
          price_kzt INTEGER NOT NULL, in_stock INTEGER NOT NULL,
          PRIMARY KEY (product_id, branch_id)
        ) STRICT;
        INSERT INTO products VALUES (1, 'Молоко 1 л'), (2, 'Хлеб белый'), (3, 'Средство для посуды');
        INSERT INTO branches VALUES (1, 'Magnum', 'Учебный филиал №1');
        INSERT INTO offers VALUES (1, 1, 444, 0);
      `)
    } finally {
      previous.close()
    }
    const catalog = openCatalog(path)
    try {
      assert.equal(catalog.listProducts().length, 14)
      assert.equal(catalog.listProducts().find(product => product.id === 3).name, 'Средство для посуды')
      assert.equal(catalog.listProducts().find(product => product.id === 103).category, 'dairy')
      const edited = catalog.listOffers(1).find(offer => offer.branchId === 1)
      assert.equal(edited.price, 444)
      assert.equal(edited.inStock, 0)
    } finally {
      catalog.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
