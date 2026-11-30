import { toOasOperationProjectionBase } from '@skmtc/core'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import type { PyIdentifierType } from '@/src/PyIdentifier.ts'

/**
 * Builds the base class of a Python operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link PySnippet}, with
 * two register methods that take Python's {@link PyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPyOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, PyIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(PySnippet, config) {
    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
