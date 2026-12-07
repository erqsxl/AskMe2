import AskMe from './AskMe'
import { PRODUCTS } from './catalog-data'
import { localCatalogEnabled, readLocalCatalog } from './local-catalog'

export default async function HomePage() {
  if (!localCatalogEnabled()) return <AskMe products={PRODUCTS} />
  try {
    const products = await readLocalCatalog()
    return <AskMe products={products} sqlite />
  } catch {
    return <AskMe products={[]} sqlite catalogUnavailable />
  }
}
