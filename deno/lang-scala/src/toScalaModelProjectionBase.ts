// No own-path export in @skmtc/core: ModelProjectionBaseConfig.
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { toModelProjectionBase } from '@skmtc/core/dsl'
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import type { ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'

/**
 * Builds the base class of a Scala model projection.
 *
 * It is core's `toModelProjectionBase` on {@link ScalaSnippet}, with two
 * register methods that take Scala's {@link ScalaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toScalaModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, ScalaIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(ScalaSnippet, config) {
    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
