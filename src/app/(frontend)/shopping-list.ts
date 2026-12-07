export const MAX_QUANTITY = 99
export type ShoppingListItem = { productId: string; quantity: number }

export function parseShoppingList(value: unknown): ShoppingListItem[] | null {
  if (!Array.isArray(value) || value.length > 100) return null
  const seen = new Set<string>()
  const items: ShoppingListItem[] = []
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') return null
    const { productId, quantity } = candidate as Partial<ShoppingListItem>
    if (typeof productId !== 'string' || !/^(?:sqlite-)?[1-9]\d{0,11}$/.test(productId) ||
        seen.has(productId) || typeof quantity !== 'number' ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null
    seen.add(productId)
    items.push({ productId, quantity })
  }
  return items
}

export function readStoredShoppingList(value: string | null | undefined) {
  if (!value) return []
  return parseShoppingList(JSON.parse(value))
}
