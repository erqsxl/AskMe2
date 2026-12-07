import 'server-only'
import { cookies } from 'next/headers'
import { createPayloadRequest, logoutOperation } from 'payload'
import { getPayloadClient } from './payload'

const sessionCookie = 'app-session'

export function createAppAuth(collection: 'users') {
  const cookieOptions = () => {
    const preview = process.env.FIGMA === '1'
    return {
      path: '/',
      httpOnly: true,
      secure: preview || process.env.NODE_ENV === 'production',
      sameSite: preview ? 'none' as const : 'lax' as const,
      partitioned: preview,
    }
  }

  async function currentUser(payload?: Awaited<ReturnType<typeof getPayloadClient>>) {
    const token = (await cookies()).get(sessionCookie)?.value
    if (!token) return null
    const client = payload ?? await getPayloadClient()
    const { user } = await client.auth({
      headers: new Headers({ Authorization: `JWT ${token}` }),
    })
    return user?.collection === collection ? user : null
  }

  return {
    currentUser,
    async login(data: { email: string; password: string }) {
      const payload = await getPayloadClient()
      const { user, token, exp } = await payload.login({
        collection, data, overrideAccess: false,
      })
      if (!user || !token || !exp) throw new Error('Missing Payload session')
      ;(await cookies()).set(sessionCookie, token, {
        ...cookieOptions(),
        expires: new Date(exp * 1000),
      })
      return user
    },
    async logout() {
      const jar = await cookies()
      if (jar.has(sessionCookie)) {
        const payload = await getPayloadClient()
        const user = await currentUser(payload)
        if (user) {
          const req = await createPayloadRequest({ payload, user })
          await logoutOperation({ collection: payload.collections[collection], req })
        }
      }
      jar.set(sessionCookie, '', { ...cookieOptions(), maxAge: 0 })
    },
  }
}

export const appAuth = createAppAuth('users')
