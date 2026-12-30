import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { BloodSnippet } from '@/src/BloodSnippet.ts'
import { register, type BloodRegisterArgs } from '@/src/register.ts'
import type { BloodIdentifierType } from '@/src/BloodIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'

/** What an OAS operation projection gets from its Blood base class, on `this`. */
export interface BloodOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, BloodProjectionRegister {}

/**
 * The class that {@link toBloodOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link BloodOasOperationProjectionInstance}.
 */
export interface BloodOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, BloodIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): BloodOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: BloodOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Blood operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link BloodSnippet}, with
 * two register methods that take Blood's {@link BloodRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toBloodOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, BloodIdentifierType, ProjectionOptions>
): BloodOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(BloodSnippet, config) {
    register(args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
