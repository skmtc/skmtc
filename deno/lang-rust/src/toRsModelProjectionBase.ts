import type {
  ModelProjectionArgs,
  ModelProjectionBaseClass,
  ModelProjectionInstance
} from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import type { RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Rust base class, on `this`. */
export interface RsModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, RsProjectionRegister {}

/**
 * The class that {@link toRsModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link RsModelProjectionInstance}.
 */
export interface RsModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, RsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): RsModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: RsModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Rust model projection.
 *
 * It is core's `toModelProjectionBase` on {@link RsSnippet}, with two
 * register methods that take Rust's {@link RsRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 *
 * Rust compiles a file only when another file declares it as a module.
 * This base declares nothing: the generator declares the module of each
 * file in a `mod.rs`, whose path a projection gives (`registerInto` with
 * `modules`).
 */
export const toRsModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, RsIdentifierType, ProjectionOptions>
): RsModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(RsSnippet, config) {
    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
