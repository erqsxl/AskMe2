import type { BranchOffer, Product } from './catalog-data'

type LocalProduct = { id: number; name: string; description: string; image: string; category: string; offers: BranchOffer[] }

function isOffer(value: unknown): value is BranchOffer {
  if (!value || typeof value !== 'object') return false
  const offer = value as Partial<BranchOffer>
  return Number.isSafeInteger(offer.branchId) && typeof offer.name === 'string' &&
    typeof offer.address === 'string' && typeof offer.price === 'number' &&
    Number.isSafeInteger(offer.price) && offer.price >= 0 &&
    (offer.inStock === 0 || offer.inStock === 1)
}

function isProduct(value: unknown): value is LocalProduct {
  if (!value || typeof value !== 'object') return false
  const product = value as Partial<LocalProduct>
  return Number.isSafeInteger(product.id) && typeof product.name === 'string' &&
    typeof product.description === 'string' && typeof product.image === 'string' && typeof product.category === 'string' &&
    Array.isArray(product.offers) && product.offers.every(isOffer)
}

function unsplashUrl(value: string) {
  try {
    const url = new URL(value)
    return url.origin === 'https://images.unsplash.com' ? url.href : ''
  } catch {
    return ''
  }
}

export function localCatalogEnabled() {
  return process.env.ASKME_USE_LOCAL_SQLITE === '1' && process.env.NODE_ENV === 'development' && process.env.FIGMA !== '1'
}

// Called only by server entrypoints. The SQLite editor binds to loopback and the
// bridge never uses a URL or port supplied by a browser.
export async function readLocalCatalog(request = fetch): Promise<Product[]> {
  const response = await request('http://127.0.0.1:3100/api/catalog', {
    cache: 'no-store',
    signal: AbortSignal.timeout(2500),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('SQLite catalog unavailable')
  const data: unknown = await response.json()
  const products = (data as { products?: unknown } | null)?.products
  if (!Array.isArray(products) || !products.every(isProduct)) throw new Error('Invalid SQLite catalog')
  return products.map(({ id, name, offers, description, image, category }) => {
    const prices = offers.filter(offer => offer.inStock).map(offer => offer.price)
    return {
      id: `sqlite-${id}`,
      name,
      price: prices.length ? Math.min(...prices) : 0,
      image: unsplashUrl(image),
      description,
      category,
      storeAvailability: [],
      offers,
    }
  })
}
