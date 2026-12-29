import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { type CsRegisterArgs, register } from '@/src/register.ts'
import type { CsIdentifierType } from '@/src/CsIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { CsProjectionRegister } from '@/src/CsProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its C# base class, on `this`. */
export interface CsOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, CsProjectionRegister {}

/**
 * The class that {@link toCsOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link CsOasOperationProjectionInstance}.
 */
export interface CsOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, CsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): CsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: CsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a C# operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link CsSnippet}, with
 * two register methods that take C#'s {@link CsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toCsOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, CsIdentifierType, ProjectionOptions>
): CsOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(CsSnippet, config) {
    register(args: CsRegisterArgs): void {
      register(this.context, {
        ...args,
        destinationPath: this.settings.exportPath
      })
    }

    registerInto(destinationPath: WorkspacePath, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
