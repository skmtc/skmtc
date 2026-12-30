import { toModelProjectionBase } from '@skmtc/core'
import type { ModelProjectionBaseConfig } from '@skmtc/core'
import { KtSnippet } from './KtSnippet.ts'
import { register, type KtRegisterArgs } from './register.ts'
import type { KtIdentifierType } from './KtIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core'
import type { KtProjectionRegister } from './KtProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Kotlin base class, on `this`. */
export interface KtModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, KtProjectionRegister {}

/**
 * The class that {@link toKtModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link KtModelProjectionInstance}.
 */
export interface KtModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, KtIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): KtModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: KtModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Build a Kotlin model projection base class.
 *
 * Thin veneer over core's `toModelProjectionBase`: passes `KtSnippet` as the
 * base (the hierarchy is language-bound at its root) and adds the register
 * ergonomics core deliberately doesn't define — typed with Kotlin's concise
 * vocabulary, which core can't name:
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
 * {@link KtIdentifierType} (so `toIdentifierType` returns the `type` bound to
 * `KtEntityType`). The base is the factory's first argument, not a config
 * field.
 *
 * The companion operation veneer {@link toKtOasOperationProjectionBase} has
 * arrived (the OAS veneer now exists, driven by gen-kotlin-sdk's Response
 * models).
 *
 * `ProjectionOptions` — the caller options the projection declares (see
 * core's `ProjectionOptions`) — is forwarded to the config unchanged.
 */
export const toKtModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, KtIdentifierType, ProjectionOptions>
): KtModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(KtSnippet, config) {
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
