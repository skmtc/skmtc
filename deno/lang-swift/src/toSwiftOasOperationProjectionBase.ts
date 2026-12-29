import type { OasOperationProjectionBaseConfig } from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import type { SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import type { SwiftProjectionRegister } from '@/src/SwiftProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Swift base class, on `this`. */
export interface SwiftOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, SwiftProjectionRegister {}

/**
 * The class that {@link toSwiftOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link SwiftOasOperationProjectionInstance}.
 */
export interface SwiftOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, SwiftIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): SwiftOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: SwiftOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Swift operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link SwiftSnippet},
 * with two register methods that take Swift's {@link SwiftRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toSwiftOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, SwiftIdentifierType, ProjectionOptions>
): SwiftOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(SwiftSnippet, config) {
    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
