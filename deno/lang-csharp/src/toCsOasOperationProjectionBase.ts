// No own-path export in core: OasOperationProjectionBaseConfig.
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { toOasOperationProjectionBase } from '@skmtc/core/dsl'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { type CsRegisterArgs, register } from '@/src/register.ts'
import type { CsIdentifierType } from '@/src/CsIdentifier.ts'

/**
 * Builds the base class of a C# operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link CsSnippet}, with
 * two register methods that take C#'s {@link CsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toCsOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, CsIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(CsSnippet, config) {
    register(args: CsRegisterArgs): void {
      register(this.context, {
        ...args,
        destinationPath: this.settings.exportPath
      })
    }

    registerInto(destinationPath: string, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
