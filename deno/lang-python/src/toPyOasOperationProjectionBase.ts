import { toOasOperationProjectionBase } from '@skmtc/core'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import type { PyIdentifierType } from '@/src/PyIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass, OasOperationProjectionConstructorArgs } from '@skmtc/core'
import type { PyProjectionRegister } from '@/src/PyProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Python base class, on `this`. */
export interface PyOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, PyProjectionRegister {}

/**
 * The class that {@link toPyOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link PyOasOperationProjectionInstance}.
 */
export interface PyOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, PyIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): PyOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: PyOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Python operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link PySnippet}, with
 * two register methods that take Python's {@link PyRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPyOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, PyIdentifierType, ProjectionOptions>
): PyOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(PySnippet, config) {
    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
