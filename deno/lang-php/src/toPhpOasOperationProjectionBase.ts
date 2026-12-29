import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { type PhpRegisterArgs, register } from '@/src/register.ts'
import type { PhpIdentifierType } from '@/src/PhpIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { PhpProjectionRegister } from '@/src/PhpProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its PHP base class, on `this`. */
export interface PhpOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, PhpProjectionRegister {}

/**
 * The class that {@link toPhpOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link PhpOasOperationProjectionInstance}.
 */
export interface PhpOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, PhpIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): PhpOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: PhpOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a PHP operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link PhpSnippet}, with
 * two register methods that take PHP's {@link PhpRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPhpOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined,
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, PhpIdentifierType, ProjectionOptions>,
): PhpOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(PhpSnippet, config) {
    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
