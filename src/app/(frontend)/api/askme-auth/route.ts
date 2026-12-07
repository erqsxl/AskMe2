import { APIError, AuthenticationError, LockedAuth, ValidationError } from 'payload'
import { localCatalogEnabled } from '../../local-catalog'

async function getCloudAuth() {
  const [{ appAuth }, { getPayloadClient }] = await Promise.all([
    import('@/lib/app-auth'),
    import('@/lib/payload'),
  ])
  return { appAuth, getPayloadClient }
}

type Profile = { name: string; email: string; phone?: string | null }
const reply = (body: { user: Profile | null } | { error: string }, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const profile = ({ name, email, phone }: Profile) => ({ name, email, phone: phone ?? '' })
const unavailable = () => reply({ error: 'Сервис аккаунтов недоступен. Попробуйте позже.' }, 503)

export async function GET(request: Request) {
  try {
    if (localCatalogEnabled()) {
      const { localAuthRequest } = await import('../../../../../local-sqlite/auth.mjs')
      return localAuthRequest(request, 'session', undefined)
    }
    const { appAuth } = await getCloudAuth()
    const user = await appAuth.currentUser()
    return reply({ user: user ? profile(user) : null })
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  const fetchSite = request.headers.get('sec-fetch-site')
  // A foreign form cannot send this header. Cross-origin fetches cannot pass preflight.
  if (request.headers.get('x-askme-auth') !== '1' || (fetchSite && fetchSite !== 'same-origin')) {
    return reply({ error: 'Запрос отклонён.' }, 403)
  }
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return reply({ error: 'Неверный запрос.' }, 400)
  }
  const { action } = body
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''

  if (action !== 'logout' && action !== 'profile' && action !== 'register' && action !== 'login') {
    return reply({ error: 'Неизвестное действие.' }, 400)
  }
  if ((action === 'profile' || action === 'register') &&
      (!name || name.length > 100 || phone.length > 32 || (phone && !/^[+\d() .-]+$/.test(phone)))) {
    return reply({ error: 'Проверьте имя и номер телефона.' }, 400)
  }
  if ((action === 'login' || action === 'register') &&
      (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !password || password.length > 128 || (action === 'register' && password.length < 8))) {
    return reply({ error: 'Проверьте email и пароль. Для регистрации нужно от 8 до 128 символов.' }, 400)
  }

  let phase = 'request'
  try {
    if (localCatalogEnabled()) {
      const { localAuthRequest } = await import('../../../../../local-sqlite/auth.mjs')
      return localAuthRequest(request, action, { name, phone, email, password })
    }
    const { appAuth, getPayloadClient } = await getCloudAuth()
    if (action === 'logout') {
      await appAuth.logout()
      return reply({ user: null })
    }
    if (action === 'profile') {
      const user = await appAuth.currentUser()
      if (!user) return reply({ error: 'Сессия истекла. Войдите снова.' }, 401)
      const payload = await getPayloadClient()
      const updated = await payload.update({
        collection: 'users',
        id: user.id,
        data: { name, phone },
        user,
        overrideAccess: false,
        context: { askmeProfileEdit: true },
      })
      return reply({ user: profile(updated) })
    }
    if (action === 'register') {
      phase = 'register'
      const payload = await getPayloadClient()
      const user = await appAuth.currentUser(payload)
      await payload.create({
        collection: 'users',
        data: { name, phone, email, password },
        overrideAccess: false,
        user,
        context: { askmeRegistration: true },
      })
    }
    phase = 'login'
    const user = await appAuth.login({ email, password })
    return reply({ user: profile(user) }, action === 'register' ? 201 : 200)
  } catch (error) {
    if (error instanceof LockedAuth) {
      return reply({ error: 'Слишком много попыток входа. Попробуйте позже.' }, 429)
    }
    if (error instanceof AuthenticationError) {
      return reply({ error: 'Неверный email или пароль.' }, 401)
    }
    if (error instanceof ValidationError) {
      return reply({
        error: action === 'register'
          ? 'Не удалось создать аккаунт. Проверьте данные. Если вы уже зарегистрированы, войдите.'
          : 'Проверьте введённые данные.',
      }, 400)
    }
    console.error('[AskMe auth]', phase, error instanceof Error ? error.name : 'unknown',
      error instanceof APIError ? error.status : '')
    return unavailable()
  }
}
