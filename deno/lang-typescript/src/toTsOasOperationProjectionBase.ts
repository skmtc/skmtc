import { toOasOperationProjectionBase } from '@skmtc/core'
import type {
  OasOperationProjectionInstance,
  OasOperationProjectionBaseClass,
  OasOperationProjectionBaseConfig,
  OasOperationProjectionConstructorArgs
} from '@skmtc/core'
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { TsSnippet } from './TsSnippet.ts'
import { register, type TsRegisterArgs } from './register.ts'
import type { TsIdentifierType } from './TsIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its TypeScript base class, on `this`. */
export interface TsOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, TsProjectionRegister {}

/**
 * The class that {@link toTsOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link TsOasOperationProjectionInstance}.
 */
export interface TsOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends
    Omit<OasOperationProjectionBaseClass<EnrichmentType, TsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (
    args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>
  ): TsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: TsOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Build a TypeScript OAS operation projection base class.
 *
 * Thin veneer over core's `toOasOperationProjectionBase`: passes `TsSnippet`
 * as the base (the hierarchy is language-bound at its root) and adds the
 * register ergonomics core deliberately doesn't define — typed with
 * TypeScript's concise vocabulary, which core can't name (F10):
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
 * The config is core's `OasOperationProjectionBaseConfig` parameterized over
 * {@link TsIdentifierType} (so `toIdentifierType`'s return tightens to the
 * `type` bound to `TsEntityType`). The base is the factory's first argument,
 * not a config field.
 *
 * `ProjectionOptions` — the caller options the projection declares (see
 * core's `ProjectionOptions`) — is forwarded to the config unchanged.
 */
export const toTsOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, TsIdentifierType, ProjectionOptions>
): TsOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(TsSnippet, config) {
    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
