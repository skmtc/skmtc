import type {
  OasOperationProjectionBaseClass,
  OasOperationProjectionBaseConfig,
  OasOperationProjectionInstance
} from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, registerModule, type RsRegisterArgs } from '@/src/register.ts'
import type { RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'

/** What an OAS operation projection gets from its Rust base class, on `this`. */
export interface RsOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, RsProjectionRegister {}

/**
 * The class that {@link toRsOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link RsOasOperationProjectionInstance}.
 */
export interface RsOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, RsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): RsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: RsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Rust operation projection.
 *
 * It is core's `toOasOperationProjectionBase` on {@link RsSnippet}, with
 * two register methods that take Rust's {@link RsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`). For a member of an Index, that is the file of
 *   the Index.
 * - `registerInto(destinationPath, args)` writes into the file you name.
 *
 * Rust compiles a file only when another file declares it as a module. A
 * projection with a file of its own declares the module of that file in
 * the `mod.rs` of the same folder, and makes its name public from there.
 * A member of an Index declares nothing: its Index declares the file.
 */
export const toRsOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, RsIdentifierType, ProjectionOptions>
): RsOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(RsSnippet, config) {
    constructor(args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>) {
      super(args)

      if (config.toIndex === undefined) {
        registerModule(this.context, {
          path: this.settings.exportPath,
          names: [this.settings.identifier.name]
        })
      }
    }

    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
