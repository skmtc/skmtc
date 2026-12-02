// No own-path export in core for OasOperationProjectionBaseConfig.
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { toOasOperationProjectionBase } from '@skmtc/core/dsl'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import type { RubyIdentifierType } from '@/src/RubyIdentifier.ts'

/**
 * Builds the base class of a Ruby operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link RubySnippet}, with
 * two register methods that take Ruby's {@link RubyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toRubyOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, RubyIdentifierType, ProjectionOptions>
) => {
  return class extends toOasOperationProjectionBase(RubySnippet, config) {
    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
