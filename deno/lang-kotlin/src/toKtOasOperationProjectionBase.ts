import { toOasOperationProjectionBase } from '@skmtc/core'
import type { OasOperationProjectionBaseConfig } from '@skmtc/core'
import { KtSnippet } from './KtSnippet.ts'
import { register, type KtRegisterArgs } from './register.ts'
import type { KtIdentifierType } from './KtIdentifier.ts'
import type { OasOperationProjectionInstance, OasOperationProjectionBaseClass, OasOperationProjectionConstructorArgs } from '@skmtc/core'
import type { KtProjectionRegister } from './KtProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What an OAS operation projection gets from its Kotlin base class, on `this`. */
export interface KtOasOperationProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends OasOperationProjectionInstance<EnrichmentType, ProjectionOptions>, KtProjectionRegister {}

/**
 * The class that {@link toKtOasOperationProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link KtOasOperationProjectionInstance}.
 */
export interface KtOasOperationProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<OasOperationProjectionBaseClass<EnrichmentType, KtIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: OasOperationProjectionConstructorArgs<EnrichmentType, ProjectionOptions>): KtOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: KtOasOperationProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Build a Kotlin OAS operation projection base class — the first
 * operation-keyed Kotlin projection family (demanded by
 * gen-kotlin-sdk's Response models, arc note `32` §C4; earlier
 * operation generators were accumulator-style and didn't need one).
 *
 * Thin veneer over core's `toOasOperationProjectionBase`: passes `KtSnippet`
 * as the base (the hierarchy is language-bound at its root) and adds the
 * register ergonomics core deliberately doesn't define — typed with Kotlin's
 * concise vocabulary, which core can't name:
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
 * {@link KtIdentifierType} (so `toIdentifierType` returns the `type` bound to
 * `KtEntityType`). The base is the factory's first argument, not a config
 * field.
 *
 * `ProjectionOptions` — the caller options the projection declares (see
 * core's `ProjectionOptions`) — is forwarded to the config unchanged.
 */
export const toKtOasOperationProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: OasOperationProjectionBaseConfig<EnrichmentType, KtIdentifierType, ProjectionOptions>
): KtOasOperationProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toOasOperationProjectionBase(KtSnippet, config) {
    /**
     * Register imports/definitions in this projection's **own** export file
     * (`this.settings.exportPath`). For a different file use
     * {@link registerInto}.
     */
    register(args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    /**
     * Register imports/definitions into an explicitly named file —
     * distinct from {@link register}, which always targets this
     * projection's own export file.
     */
    registerInto(destinationPath: WorkspacePath, args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
