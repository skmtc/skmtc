import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { register, type CsRegisterArgs } from '@/src/register.ts'
import type { CsIdentifierType } from '@/src/CsIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { CsProjectionRegister } from '@/src/CsProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its C# base class, on `this`. */
export interface CsModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, CsProjectionRegister {}

/**
 * The class that {@link toCsModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link CsModelProjectionInstance}.
 */
export interface CsModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, CsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): CsModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: CsModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a C# model projection.
 *
 * It is core's `toModelProjectionBase` on {@link CsSnippet}, with two
 * register methods that take C#'s {@link CsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toCsModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, CsIdentifierType, ProjectionOptions>
): CsModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(CsSnippet, config) {
    register(args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
