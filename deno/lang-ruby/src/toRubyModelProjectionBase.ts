// No own-path export in core for ModelProjectionBaseConfig.
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { toModelProjectionBase } from '@skmtc/core/dsl'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import type { RubyIdentifierType } from '@/src/RubyIdentifier.ts'

/**
 * Builds the base class of a Ruby model projection.
 *
 * It is core's `toModelProjectionBase` on {@link RubySnippet}, with two
 * register methods that take Ruby's {@link RubyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toRubyModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, RubyIdentifierType, ProjectionOptions>
) => {
  return class extends toModelProjectionBase(RubySnippet, config) {
    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
