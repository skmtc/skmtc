import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { GoSnippet } from '@/src/GoSnippet.ts'
import { register, type GoRegisterArgs } from '@/src/register.ts'
import type { GoIdentifierType } from '@/src/GoIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Go base class, on `this`. */
export interface GoOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, GoProjectionRegister {}

/**
 * The class that {@link toGoOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link GoOasOperationProjectionInstance}.
 */
export interface GoOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, GoIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): GoOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: GoOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Go operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link GoSnippet}, with
 * two register methods that take Go's {@link GoRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toGoOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, GoIdentifierType, ProjectionOptions>
): GoOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(GoSnippet, config) {
    register(args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
