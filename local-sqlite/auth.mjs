import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { parseShoppingList, readStoredShoppingList } from '../src/app/(frontend)/shopping-list.ts'

const baseURL = 'http://127.0.0.1:3000'
const basePath = '/api/askme-auth'
const hosts = new Set(['127.0.0.1:3000', 'localhost:3000'])
const trustedOrigins = [...hosts].map(host => `http://${host}`)

function readOrCreateSecret(path) {
  try {
    writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  const secret = readFileSync(path, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('Invalid local auth key')
  return secret
}

function json(body, status = 200, source) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  for (const cookie of source?.headers.getSetCookie() ?? []) headers.append('Set-Cookie', cookie)
  return Response.json(body, { status, headers })
}

function publicProfile(user) {
  return user ? { name: user.name, email: user.email, phone: user.phone ?? '' } : null
}

export async function openLocalAuth(path) {
  const secret = readOrCreateSecret(`${path}.auth-key`)
  const database = new DatabaseSync(path, { timeout: 3000 })
  try {
    const options = {
      database,
      secret,
      baseURL,
      basePath,
      trustedOrigins,
      emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
      user: {
        modelName: 'users',
        additionalFields: { phone: { type: /** @type {const} */ ('string'), required: false } },
      },
      account: { modelName: 'auth_accounts' },
      session: { modelName: 'auth_sessions', expiresIn: 60 * 60 * 24 },
      verification: { modelName: 'auth_verifications' },
      advanced: { cookiePrefix: 'askme-local', ipAddress: { ipAddressHeaders: ['x-askme-local-client'] } },
      rateLimit: { enabled: true },
    }
    await (await getMigrations(options)).runMigrations()
    const auth = betterAuth(options)
    database.exec(`
      CREATE TABLE IF NOT EXISTS shopping_lists (
        user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        entries TEXT NOT NULL CHECK (json_valid(entries))
      ) STRICT
    `)
    const getList = database.prepare('SELECT entries FROM shopping_lists WHERE user_id = ?')
    const saveList = database.prepare(`
      INSERT INTO shopping_lists (user_id, entries) VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET entries = excluded.entries
    `)

    async function handle(request, action, input = {}) {
      const host = request.headers.get('host')
      const origin = request.headers.get('origin')
      if (!hosts.has(host) || (origin !== null && origin !== `http://${host}`)) {
        return json({ error: 'Откройте AskMe по адресу http://127.0.0.1:3000.' }, 403)
      }
      const headers = new Headers({ 'x-askme-local-client': '127.0.0.1' })
      for (const name of ['cookie', 'origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode']) {
        const value = request.headers.get(name)
        if (value) headers.set(name, value)
      }
      const call = (endpoint, body) => {
        const url = `${baseURL}${basePath}${endpoint}`
        return auth.handler(body === undefined
          ? new Request(url, { headers })
          : new Request(url, {
              method: 'POST',
              headers: new Headers([...headers, ['Content-Type', 'application/json']]),
              body: JSON.stringify(body),
            }))
      }
      const failed = (response, message, status = response.status) =>
        response.status >= 500
          ? json({ error: 'Локальная база аккаунтов недоступна. Перезапустите AskMe.' }, 503)
          : response.status === 429
            ? json({ error: 'Слишком много попыток. Попробуйте через минуту.' }, 429)
            : json({ error: message }, status)
      const session = async () => {
        const response = await call('/get-session')
        if (!response.ok) return { response, user: null }
        return { response, user: (await response.json())?.user ?? null }
      }

      if (action === 'session') {
        const { user, response } = await session()
        return response.ok
          ? json({ user: publicProfile(user) }, 200, response)
          : failed(response, 'Не удалось проверить сессию.')
      }
      if (action === 'shopping-list') {
        const { user, response } = await session()
        if (!response.ok) return failed(response, 'Не удалось проверить сессию.')
        if (!user) return json({ error: 'Войдите, чтобы открыть свой список покупок.' }, 401, response)
        if (request.headers.get('x-askme-list-owner') !== encodeURIComponent(user.email)) {
          return json({ error: 'Аккаунт изменился. Обновите страницу.' }, 409, response)
        }
        const exists = database.prepare('SELECT 1 FROM products WHERE id = ?')
        const hasProduct = ({ productId }) => productId.startsWith('sqlite-') && !!exists.get(Number(productId.slice(7)))
        if (input.items !== undefined) {
          const items = parseShoppingList(input.items)
          if (!items || !items.every(hasProduct)) return json({ error: 'Некорректный список покупок.' }, 400, response)
          saveList.run(user.id, JSON.stringify(items))
          return json({ items }, 200, response)
        }
        const items = readStoredShoppingList(getList.get(user.id)?.entries)
        if (!items) throw new Error('Invalid shopping list')
        return json({ items: items.filter(hasProduct) }, 200, response)
      }
      if (action === 'logout') {
        const response = await call('/sign-out', {})
        return response.ok ? json({ user: null }, 200, response) : failed(response, 'Не удалось выйти.')
      }
      if (action === 'profile') {
        const { user, response: current } = await session()
        if (!current.ok) return failed(current, 'Не удалось проверить сессию.')
        if (!user) return json({ error: 'Сессия истекла. Войдите снова.' }, 401)
        const response = await call('/update-user', { name: input.name, phone: input.phone })
        return response.ok
          ? json({ user: publicProfile({ ...user, name: input.name, phone: input.phone }) }, 200, response)
          : failed(response, 'Не удалось сохранить профиль.')
      }
      if (action !== 'register' && action !== 'login') return json({ error: 'Неизвестное действие.' }, 400)
      const register = action === 'register'
      const credentials = { email: input.email, password: input.password }
      const response = register
        ? await call('/sign-up/email', { ...credentials, name: input.name, phone: input.phone })
        : await call('/sign-in/email', credentials)
      if (!response.ok) {
        return failed(response, register
          ? 'Не удалось создать аккаунт. Если вы уже зарегистрированы, войдите.'
          : 'Неверный email или пароль.')
      }
      const { user } = await response.json()
      return json({ user: publicProfile(user) }, register ? 201 : 200, response)
    }

    return { handle, close: () => database.close() }
  } catch (error) {
    database.close()
    throw error
  }
}

let instance
export async function localAuthRequest(request, action, input) {
  const path = process.env.ASKME_LOCAL_DB_PATH
  if (!path) return json({ error: 'Запустите сайт командой node local-sqlite/start.mjs.' }, 503)
  try {
    instance ??= openLocalAuth(path).catch(error => { instance = undefined; throw error })
    return await (await instance).handle(request, action, input)
  } catch (error) {
    console.error('[AskMe SQLite auth]', error instanceof Error ? error.name : 'unknown')
    return json({ error: 'Локальная база аккаунтов недоступна. Перезапустите AskMe.' }, 503)
  }
}
