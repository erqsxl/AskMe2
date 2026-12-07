import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { openLocalAuth } from './auth.mjs'
import { openCatalog } from './database.mjs'

const origin = 'http://127.0.0.1:3000'
function request(cookie = '', from = origin, host = '127.0.0.1:3000') {
  return new Request(`${origin}/api/askme-auth`, {
    headers: { Host: host, Origin: from, Cookie: cookie },
  })
}

test('keeps local accounts in the catalog database across restarts without storing plaintext passwords', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'askme-auth-test-'))
  const path = join(dir, 'askme.db')
  let auth
  try {
    const catalog = openCatalog(path)
    try {
      assert.equal(catalog.listProducts().length, 14)
      assert.ok(catalog.saveOffer({ productId: 1, branchId: 1, price: 475, inStock: 1 }))
    } finally {
      catalog.close()
    }
    auth = await openLocalAuth(path)
    const credentials = { email: 'student@example.test', password: 'Synthetic-test-pass-42' }
    const profile = { name: 'Учебный пользователь', phone: '' }

    assert.equal((await auth.handle(request(), 'profile', profile)).status, 401)
    assert.equal((await auth.handle(request('', 'http://other.test'), 'register', { ...profile, ...credentials })).status, 403)
    assert.equal((await auth.handle(request('', '', 'other.test:3000'), 'session')).status, 403)
    const created = await auth.handle(request(), 'register', { ...profile, ...credentials })
    assert.equal(created.status, 201)
    assert.deepEqual(await created.json(), { user: { ...profile, email: credentials.email } })
    const setCookie = created.headers.getSetCookie()
    assert.ok(setCookie.some(value => /HttpOnly/i.test(value)))
    const cookie = setCookie.map(value => value.split(';')[0]).join('; ')
    assert.equal((await (await auth.handle(request(cookie), 'session')).json()).user?.email, credentials.email)
    const updated = await auth.handle(request(cookie), 'profile', { name: 'Новое имя', phone: '+77000000000' })
    assert.equal(updated.status, 200)

    auth.close()
    auth = await openLocalAuth(path)
    assert.equal((await (await auth.handle(request(cookie), 'session')).json()).user.name, 'Новое имя')
    const signedOut = await auth.handle(request(cookie), 'logout')
    assert.equal(signedOut.status, 200)
    assert.deepEqual(await (await auth.handle(request(cookie), 'session')).json(), { user: null })
    assert.equal((await auth.handle(request(), 'login', { ...credentials, password: 'Incorrect-test-value' })).status, 401)
    const signedIn = await auth.handle(request(), 'login', credentials)
    assert.equal(signedIn.status, 200)
    assert.deepEqual((await signedIn.json()).user, { name: 'Новое имя', phone: '+77000000000', email: credentials.email })

    const db = new DatabaseSync(path, { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM users').get().count, 1)
      const { password } = db.prepare('SELECT password FROM auth_accounts').get()
      assert.ok(password && password !== credentials.password)
      assert.equal(db.prepare('SELECT price_kzt FROM offers WHERE product_id = 1 AND branch_id = 1').get().price_kzt, 475)
    } finally {
      db.close()
    }
  } finally {
    auth?.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('shopping lists are private and restored only for their original account', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'askme-list-test-'))
  const path = join(dir, 'askme.db')
  openCatalog(path).close()
  let auth = await openLocalAuth(path)
  const first = { name: 'Первый', email: 'first@example.test', password: 'Synthetic-first-pass' }
  const second = { name: 'Второй', email: 'second@example.test', password: 'Synthetic-second-pass' }
  const cookieOf = response => response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
  const list = (cookie, owner, items) => {
    const req = request(cookie)
    req.headers.set('X-AskMe-List-Owner', encodeURIComponent(owner))
    return auth.handle(req, 'shopping-list', { items })
  }

  try {
    const firstSignup = await auth.handle(request(), 'register', first)
    assert.equal(firstSignup.status, 201)
    const firstCookie = cookieOf(firstSignup)
    const firstItems = [{ productId: 'sqlite-1', quantity: 2 }]
    assert.equal((await list(firstCookie, first.email, firstItems)).status, 200)
    assert.equal((await list(firstCookie, first.email, [{ productId: 'sqlite-9999', quantity: 1 }])).status, 400)

    assert.equal((await auth.handle(request(firstCookie), 'logout')).status, 200)
    assert.equal((await list(firstCookie, first.email)).status, 401)
    const secondSignup = await auth.handle(request(), 'register', second)
    assert.equal(secondSignup.status, 201)
    const secondCookie = cookieOf(secondSignup)
    assert.deepEqual(await (await list(secondCookie, second.email)).json(), { items: [] })
    assert.equal((await list(secondCookie, first.email, [])).status, 409)
    const secondItems = [{ productId: 'sqlite-2', quantity: 1 }]
    assert.equal((await list(secondCookie, second.email, secondItems)).status, 200)

    auth.close()
    auth = await openLocalAuth(path)
    const firstLogin = await auth.handle(request(), 'login', first)
    assert.equal(firstLogin.status, 200)
    const returning = cookieOf(firstLogin)
    assert.deepEqual(await (await list(returning, first.email)).json(), { items: firstItems })
    assert.equal((await list(returning, first.email, [])).status, 200)
    assert.deepEqual(await (await list(secondCookie, second.email)).json(), { items: secondItems })
  } finally {
    auth.close()
    await rm(dir, { recursive: true, force: true })
  }
})
