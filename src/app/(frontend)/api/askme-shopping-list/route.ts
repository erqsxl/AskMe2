import { PRODUCTS } from '../../catalog-data'
import { localCatalogEnabled } from '../../local-catalog'
import { parseShoppingList, readStoredShoppingList, type ShoppingListItem } from '../../shopping-list'

const reply = (body: { items: ShoppingListItem[] } | { error: string }, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const knownProducts = new Set(PRODUCTS.map(({ id }) => id))

async function handle(request: Request, items?: ShoppingListItem[]) {
  try {
    if (localCatalogEnabled()) {
      const { localAuthRequest } = await import('../../../../../local-sqlite/auth.mjs')
      return localAuthRequest(request, 'shopping-list', { items })
    }
    const { appAuth } = await import('@/lib/app-auth')
    const { getPayloadClient } = await import('@/lib/payload')
    const user = await appAuth.currentUser()
    if (!user) return reply({ error: 'Войдите, чтобы открыть свой список покупок.' }, 401)
    // An old tab must not read or overwrite another account after a session switch.
    if (request.headers.get('x-askme-list-owner') !== encodeURIComponent(user.email)) {
      return reply({ error: 'Аккаунт изменился. Обновите страницу.' }, 409)
    }
    const payload = await getPayloadClient()
    const options = { collection: 'users' as const, id: user.id, user, overrideAccess: false, depth: 0 }
    if (items !== undefined) {
      if (items.some(({ productId }) => !knownProducts.has(productId))) {
        return reply({ error: 'Некоторые товары больше недоступны.' }, 400)
      }
      await payload.update({
        ...options,
        data: { shoppingList: JSON.stringify(items) },
        context: { askmeShoppingList: true },
      })
      return reply({ items })
    }
    const doc = await payload.findByID({ ...options, select: { shoppingList: true } })
    const saved = readStoredShoppingList(doc.shoppingList)
    if (!saved) throw new Error('Invalid shopping list')
    return reply({ items: saved.filter(({ productId }) => knownProducts.has(productId)) })
  } catch {
    return reply({ error: 'Не удалось открыть или сохранить список. Попробуйте снова.' }, 503)
  }
}

export function GET(request: Request) {
  return handle(request)
}

export async function PUT(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  if (!request.headers.has('x-askme-list-owner') || (site && site !== 'same-origin')) {
    return reply({ error: 'Запрос отклонён.' }, 403)
  }
  const data: unknown = await request.json().catch(() => null)
  const items = parseShoppingList(data)
  if (!items) return reply({ error: 'Некорректный список покупок.' }, 400)
  return handle(request, items)
}
