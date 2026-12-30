import {
  type ModelProjectionBaseConfig,
  toModelProjectionBase,
} from '@skmtc/core/toModelProjectionBase'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { type ErlangRegisterArgs, register } from '@/src/register.ts'
import type { ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { ErlangProjectionRegister } from '@/src/ErlangProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Erlang base class, on `this`. */
export interface ErlangModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, ErlangProjectionRegister {}

/**
 * The class that {@link toErlangModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link ErlangModelProjectionInstance}.
 */
export interface ErlangModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, ErlangIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): ErlangModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: ErlangModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of an Erlang model projection.
 *
 * It is core's `toModelProjectionBase` on {@link ErlangSnippet}, with two
 * register methods that take Erlang's {@link ErlangRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toErlangModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: ModelProjectionBaseConfig<EnrichmentType, ErlangIdentifierType, ProjectionOptions>,
): ErlangModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(ErlangSnippet, config) {
    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
