import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import type { JavaIdentifierType } from '@/src/JavaIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { JavaProjectionRegister } from '@/src/JavaProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Java base class, on `this`. */
export interface JavaOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, JavaProjectionRegister {}

/**
 * The class that {@link toJavaOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link JavaOasOperationProjectionInstance}.
 */
export interface JavaOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, JavaIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): JavaOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: JavaOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Java operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link JavaSnippet},
 * with two register methods that take Java's {@link JavaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file
 *   of the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toJavaOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, JavaIdentifierType, ProjectionOptions>
): JavaOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(JavaSnippet, config) {
    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
