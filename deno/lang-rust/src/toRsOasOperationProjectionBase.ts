import type {
  OasOperationProjectionBaseClass,
  OasOperationProjectionBaseConfig,
  OasOperationProjectionInstance
} from '@skmtc/core/toOasOperationProjectionBase'
import { toOasOperationProjectionBase } from '@skmtc/core/toOasOperationProjectionBase'
import type { OasOperationProjectionConstructorArgs } from '@skmtc/core/oasOperationTypes'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import type { RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Rust base class, on `this`. */
export interface RsOasOperationProjectionInstance<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, RsProjectionRegister {}

/**
 * The class that {@link toRsOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link RsOasOperationProjectionInstance}.
 */
export interface RsOasOperationProjectionBaseClass<
  EnrichmentType = undefined,
  ProjectionOptions = undefined
> extends Omit<
  OasOperationProjectionBaseClass<EnrichmentType, RsIdentifierType, ProjectionOptions>,
  'prototype'
> {
  new (
    args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>
  ): RsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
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
 * Rust compiles a file only when another file declares it as a module.
 * This base declares nothing: the generator declares the module of each
 * file in a `mod.rs`, whose path a projection gives (`registerInto` with
 * `modules`).
 */
export const toRsOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, RsIdentifierType, ProjectionOptions>
): RsOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(RsSnippet, config) {
    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
