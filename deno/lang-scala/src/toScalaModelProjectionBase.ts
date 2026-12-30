import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import type { ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { ScalaProjectionRegister } from '@/src/ScalaProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Scala base class, on `this`. */
export interface ScalaModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, ScalaProjectionRegister {}

/**
 * The class that {@link toScalaModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link ScalaModelProjectionInstance}.
 */
export interface ScalaModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, ScalaIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): ScalaModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: ScalaModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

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
  ProjectionOptions = undefined,
>(
  config: ModelProjectionBaseConfig<EnrichmentType, ScalaIdentifierType, ProjectionOptions>,
): ScalaModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(ScalaSnippet, config) {
    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
