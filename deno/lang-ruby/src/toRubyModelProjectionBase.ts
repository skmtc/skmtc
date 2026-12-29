import { toModelProjectionBase, type ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { RubySnippet } from '@/src/RubySnippet.ts'
import { register, type RubyRegisterArgs } from '@/src/register.ts'
import type { RubyIdentifierType } from '@/src/RubyIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { RubyProjectionRegister } from '@/src/RubyProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Ruby base class, on `this`. */
export interface RubyModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, RubyProjectionRegister {}

/**
 * The class that {@link toRubyModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link RubyModelProjectionInstance}.
 */
export interface RubyModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, RubyIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): RubyModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: RubyModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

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
): RubyModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(RubySnippet, config) {
    register(args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RubyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
