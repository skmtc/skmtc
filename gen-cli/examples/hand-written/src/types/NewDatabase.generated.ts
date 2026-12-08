import { z } from 'zod'

// The schema is gen-zod's, and the type is gen-typescript's. Both write a model to this file.
export const newDatabase = z.object({
  name: z.string(),
  primary_location_hint: z.enum(['weur', 'enam']).optional(),
  token: z.string().optional(),
  force: z.boolean().optional(),
})

export type NewDatabase = {
  name: string
  primary_location_hint?: 'weur' | 'enam' | undefined
  token?: string | undefined
  force?: boolean | undefined
}
