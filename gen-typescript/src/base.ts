import { toTsModelProjectionBase } from '@skmtc/lang-typescript'
import { toModelPath, toTypeName } from './naming.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'

export const TypescriptBase = toTsModelProjectionBase<EnrichmentSchema>({
  id: '@skmtc/gen-typescript',

  // This clone: the gen-zod clone's naming (see naming.ts). Upstream's
  // capitalize(camelCase(refName)) drops `_`, so two of Cloudflare's refNames
  // got one name, and it leaves `2fa` as an invalid name.
  toIdentifierName({ ref }): string {
    return toTypeName(ref.refName)
  },

  toIdentifierType: () => ({ type: 'type' }),

  // This clone: the gen-zod clone's file, as upstream gen-zod and
  // gen-typescript share one file (see naming.ts).
  toExportPath({ ref }): string {
    return toModelPath(ref.refName)
  },

  toEnrichmentSchema
})
