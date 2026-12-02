// No own-path export in core: ModelProjectionBaseConfig.
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { toModelProjectionBase } from '@skmtc/core/dsl'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { register, type CsRegisterArgs } from '@/src/register.ts'
import type { CsIdentifierType } from '@/src/CsIdentifier.ts'

/**
 * Builds the base class of a C# model projection.
 *
 * It is core's `toModelProjectionBase` on {@link CsSnippet}, with two
 * register methods that take C#'s {@link CsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toCsModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, CsIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(CsSnippet, config) {
    register(args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
