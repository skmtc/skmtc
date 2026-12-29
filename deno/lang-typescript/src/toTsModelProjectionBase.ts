import { toModelProjectionBase } from '@skmtc/core'
import type {
  ModelProjectionInstance,
  ModelProjectionBaseClass,
  ModelProjectionBaseConfig,
  ModelProjectionArgs
} from '@skmtc/core'
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { TsSnippet } from './TsSnippet.ts'
import { register, type TsRegisterArgs } from './register.ts'
import type { TsIdentifierType } from './TsIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its TypeScript base class, on `this`. */
export interface TsModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, TsProjectionRegister {}

/**
 * The class that {@link toTsModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link TsModelProjectionInstance}.
 */
export interface TsModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends
    Omit<ModelProjectionBaseClass<EnrichmentType, TsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (
    args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>
  ): TsModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: TsModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Build a TypeScript model projection base class.
 *
 * Thin veneer over core's `toModelProjectionBase`: passes `TsSnippet` as the
 * base (the hierarchy is language-bound at its root) and adds the register
 * ergonomics core deliberately doesn't define — typed with TypeScript's
 * concise vocabulary, which core can't name (F10):
 *
 * - `register(args)` — **own-file**: `destinationPath` is always this
 *   projection's `settings.exportPath` (the foundation rule; never a
 *   fallback).
 * - `registerInto(destinationPath, args)` — the explicit cross-file path.
 *
 * Both delegate to this package's register *function* — never
 * `super.register` (lang-base members are type-erased on core's factory
 * result).
 *
 * The config is core's `ModelProjectionBaseConfig` parameterized over
 * {@link TsIdentifierType} (so `toIdentifierType`'s return tightens to the
 * `type` bound to `TsEntityType`). The base is the factory's first argument,
 * not a config field.
 *
 * `ProjectionOptions` — the caller options the projection declares (see
 * core's `ProjectionOptions`) — is forwarded to the config unchanged.
 */
export const toTsModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, TsIdentifierType, ProjectionOptions>
): TsModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(TsSnippet, config) {
    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
