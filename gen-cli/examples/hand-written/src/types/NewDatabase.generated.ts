import { z } from 'zod'

export const newDatabase = z.object({
  name: z.string(),
  primary_location_hint: z.enum(['weur', 'enam']).optional(),
  token: z.string().optional(),
  force: z.boolean().optional(),
})
