import { toModelProjectionBase } from '@skmtc/core'
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import type { PyIdentifierType } from '@/src/PyIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core'
import type { PyProjectionRegister } from '@/src/PyProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Python base class, on `this`. */
export interface PyModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, PyProjectionRegister {}

/**
 * The class that {@link toPyModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link PyModelProjectionInstance}.
 */
export interface PyModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, PyIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): PyModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: PyModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Python model projection.
 *
 * It is core's `toModelProjectionBase` on {@link PySnippet}, with two
 * register methods that take Python's {@link PyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPyModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, PyIdentifierType, ProjectionOptions>
): PyModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(PySnippet, config) {
    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
