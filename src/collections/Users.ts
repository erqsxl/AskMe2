import type { Access, CollectionConfig } from 'payload'
import { readStoredShoppingList } from '../app/(frontend)/shopping-list'

const ownProfile: Access = ({ req: { user } }) =>
  user?.collection === 'users' ? { id: { equals: user.id } } : false

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Аккаунт AskMe', plural: 'Аккаунты AskMe' },
  admin: { hidden: true, useAsTitle: 'email' },
  auth: { useSessions: true, tokenExpiration: 60 * 60 * 24 },
  // Keep signup and session changes on the app's validated routes only.
  endpoints: false,
  graphQL: false,
  access: {
    admin: () => false,
    create: ({ req }) => req.context.askmeRegistration === true,
    read: ownProfile,
    update: (args) => (args.req.context.askmeProfileEdit === true || args.req.context.askmeShoppingList === true) && ownProfile(args),
    delete: () => false,
  },
  fields: [
    { name: 'name', type: 'text', required: true, minLength: 1, maxLength: 100 },
    { name: 'phone', type: 'text', maxLength: 32 },
    {
      name: 'shoppingList',
      type: 'text',
      maxLength: 5000,
      access: { create: () => false, update: ({ req }) => req.context.askmeShoppingList === true },
      validate: (value: unknown) => {
        try {
          if (value == null || (typeof value === 'string' && readStoredShoppingList(value) !== null)) return true
        } catch {}
        return 'Некорректный список покупок.'
      },
    },
  ],
}
