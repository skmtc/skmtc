import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import type { SwiftEntityType } from '@/src/createIdentifier.ts'
import { isSwiftIdentifier, type SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { SwiftProjectionRegister } from '@/src/SwiftProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Swift base class, on `this`. */
export interface SwiftModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, SwiftProjectionRegister {
  /**
   * Set the kind of the projection's declaration: a struct, an enum or a type
   * alias. Call it in the constructor, with the kind that the value has.
   */
  declareAs(type: SwiftEntityType): void
}

/**
 * The class that {@link toSwiftModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link SwiftModelProjectionInstance}.
 */
export interface SwiftModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, SwiftIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): SwiftModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: SwiftModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Swift model projection.
 *
 * It is core's `toModelProjectionBase` on {@link SwiftSnippet}, with two
 * register methods that take Swift's {@link SwiftRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toSwiftModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, SwiftIdentifierType, ProjectionOptions>
): SwiftModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(SwiftSnippet, config) {
    /**
     * Sets the kind of the projection's declaration: a struct, an enum or
     * a type alias. Call it in the constructor, with the kind that the
     * value has. `toIdentifierType` runs before the value exists, so a
     * generator whose kind depends on the schema gives a fixed kind there
     * and the real one here.
     */
    declareAs(type: SwiftEntityType): void {
      const { identifier } = this.settings

      if (!isSwiftIdentifier(identifier)) {
        throw new Error(`Cannot set the kind of '${identifier.name}': it is not a Swift identifier`)
      }

      identifier.type = type
    }

    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
