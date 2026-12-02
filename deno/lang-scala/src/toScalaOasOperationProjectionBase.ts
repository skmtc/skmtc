// No own-path export in @skmtc/core: OasOperationProjectionBaseConfig.
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { toOasOperationProjectionBase } from '@skmtc/core/dsl'
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import type { ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'

/**
 * Builds the base class of a Scala operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link ScalaSnippet}, with
 * two register methods that take Scala's {@link ScalaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toScalaOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, ScalaIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(ScalaSnippet, config) {
    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
