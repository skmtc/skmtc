import { toModelProjectionBase } from '@skmtc/core'
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import type { PyIdentifierType } from '@/src/PyIdentifier.ts'

/**
 * Builds the base class of a Python model projection.
 *
 * It is core's `toModelProjectionBase` on {@link PySnippet}, with two
 * register methods that take Python's {@link PyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPyModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, PyIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(PySnippet, config) {
    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
