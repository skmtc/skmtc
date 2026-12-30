import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { GoSnippet } from '@/src/GoSnippet.ts'
import { register, type GoRegisterArgs } from '@/src/register.ts'
import type { GoIdentifierType } from '@/src/GoIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Go base class, on `this`. */
export interface GoModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, GoProjectionRegister {}

/**
 * The class that {@link toGoModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link GoModelProjectionInstance}.
 */
export interface GoModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, GoIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): GoModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: GoModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Go model projection.
 *
 * It is core's `toModelProjectionBase` on {@link GoSnippet}, with two
 * register methods that take Go's {@link GoRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toGoModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, GoIdentifierType, ProjectionOptions>
): GoModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(GoSnippet, config) {
    register(args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
