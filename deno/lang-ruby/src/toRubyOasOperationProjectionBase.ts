import {
  toOasOperationProjectionBase,
  type OasOperationProjectionBaseConfig
} from '@skmtc/core/toOasOperationProjectionBase'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import type { RubyIdentifierType } from '@/src/RubyIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { RubyProjectionRegister } from '@/src/RubyProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Ruby base class, on `this`. */
export interface RubyOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, RubyProjectionRegister {}

/**
 * The class that {@link toRubyOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link RubyOasOperationProjectionInstance}.
 */
export interface RubyOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, RubyIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): RubyOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: RubyOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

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
): RubyOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(RubySnippet, config) {
    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
