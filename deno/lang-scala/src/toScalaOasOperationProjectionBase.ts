import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import type { ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { ScalaProjectionRegister } from '@/src/ScalaProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Scala base class, on `this`. */
export interface ScalaOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, ScalaProjectionRegister {}

/**
 * The class that {@link toScalaOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link ScalaOasOperationProjectionInstance}.
 */
export interface ScalaOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, ScalaIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): ScalaOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: ScalaOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Scala operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link ScalaSnippet}, with
 * two register methods that take Scala's {@link ScalaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toScalaOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, ScalaIdentifierType, ProjectionOptions>,
): ScalaOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(ScalaSnippet, config) {
    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
