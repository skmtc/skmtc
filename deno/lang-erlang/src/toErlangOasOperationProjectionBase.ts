import {
  type OasOperationProjectionBaseConfig,
  toOasOperationProjectionBase,
} from '@skmtc/core/toOasOperationProjectionBase'
import { ErlangSnippet } from '@/src/ErlangSnippet.ts'
import { type ErlangRegisterArgs, register } from '@/src/register.ts'
import type { ErlangIdentifierType } from '@/src/ErlangIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { ErlangProjectionRegister } from '@/src/ErlangProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Erlang base class, on `this`. */
export interface ErlangOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, ErlangProjectionRegister {}

/**
 * The class that {@link toErlangOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link ErlangOasOperationProjectionInstance}.
 */
export interface ErlangOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, ErlangIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): ErlangOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: ErlangOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of an Erlang operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link ErlangSnippet},
 * with two register methods that take Erlang's {@link ErlangRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toErlangOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, ErlangIdentifierType, ProjectionOptions>,
): ErlangOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(ErlangSnippet, config) {
    register(args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ErlangRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
