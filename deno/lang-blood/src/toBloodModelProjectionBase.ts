import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { BloodSnippet } from '@/src/BloodSnippet.ts'
import { register, type BloodRegisterArgs } from '@/src/register.ts'
import type { BloodIdentifierType } from '@/src/BloodIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'

/** What a model projection gets from its Blood base class, on `this`. */
export interface BloodModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, BloodProjectionRegister {}

/**
 * The class that {@link toBloodModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link BloodModelProjectionInstance}.
 */
export interface BloodModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, BloodIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): BloodModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: BloodModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Blood model projection.
 *
 * It is core's `toModelProjectionBase` on {@link BloodSnippet}, with two
 * register methods that take Blood's {@link BloodRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toBloodModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, BloodIdentifierType, ProjectionOptions>
): BloodModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(BloodSnippet, config) {
    register(args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
