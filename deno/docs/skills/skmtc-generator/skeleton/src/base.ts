import { camelCase, decapitalize, toModelName } from '@skmtc/core'
import type { WorkspacePath } from '@skmtc/core'
import { sanitizeIdentifier, toTsModelProjectionBase } from '@skmtc/lang-typescript'
import denoJson from '../deno.json' with { type: 'json' }
import type { EnrichmentSchema } from './enrichments.ts'

export const MyLibBase = toTsModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  // SLOT(naming): the emitted binding name, derived from the ref ONLY
  // (deterministic; never operationId, never construction-dependent).
  // The engine stores the name as returned, so return a valid binding:
  // a schema named `Default` would otherwise give `export const default`.
  // `toModelName` names a component by its `refName`, and any other target
  // by its whole pointer, as `refName` alone repeats (`…/properties/disk`).
  toIdentifierName({ ref }): string {
    return sanitizeIdentifier(decapitalize(toModelName(ref, name => camelCase(name))))
  },

  // SLOT(identifier-kind): 'variable' for schema values; 'type' or
  // 'interface' would make consumers import it type-only.
  toIdentifierType: () => ({ type: 'variable' }),

  // SLOT(export-path): where each model's file lives. '@/' is basePath,
  // and the path after it is always spelled with forward slashes; keep
  // the .generated.ts suffix convention. The engine passes
  // `toWorkspacePath`, the one function that makes a `WorkspacePath`.
  toExportPath({ ref, enrichments, variant, toWorkspacePath }): WorkspacePath {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/models/${name}.generated.ts`)
  },
})
