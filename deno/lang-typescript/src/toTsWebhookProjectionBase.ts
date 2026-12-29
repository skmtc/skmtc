import { toWebhookProjectionBase } from '@skmtc/core'
import type {
  WebhookProjectionInstance,
  WebhookProjectionBaseClass,
  WebhookProjectionBaseConfig,
  WebhookProjectionConstructorArgs
} from '@skmtc/core'
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { TsSnippet } from './TsSnippet.ts'
import { register, type TsRegisterArgs } from './register.ts'
import type { TsIdentifierType } from './TsIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a webhook projection gets from its TypeScript base class, on `this`. */
export interface TsWebhookProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends WebhookProjectionInstance<EnrichmentType, ProjectionOptions>, TsProjectionRegister {}

/**
 * The class that {@link toTsWebhookProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link TsWebhookProjectionInstance}.
 */
export interface TsWebhookProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends
    Omit<WebhookProjectionBaseClass<EnrichmentType, TsIdentifierType, ProjectionOptions>, 'prototype'> {
  new (
    args: WebhookProjectionConstructorArgs<EnrichmentType, ProjectionOptions>
  ): TsWebhookProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: TsWebhookProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Build a TypeScript webhook projection base class.
 *
 * Sibling of {@link toTsOasOperationProjectionBase} for the OpenAPI 3.1
 * webhook subject. Thin veneer over core's `toWebhookProjectionBase`:
 * passes `TsSnippet` as the base (the hierarchy is language-bound at its
 * root) and adds the register ergonomics core deliberately doesn't define —
 * typed with TypeScript's concise vocabulary, which core can't name:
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
 * The config is core's `WebhookProjectionBaseConfig` parameterized over
 * {@link TsIdentifierType} (so `toIdentifierType`'s return tightens to the
 * `type` bound to `TsEntityType`).
 * The base is the factory's first argument, not a config field.
 *
 * `ProjectionOptions` — the caller options the projection declares (see
 * core's `ProjectionOptions`) — is forwarded to the config unchanged.
 */
export const toTsWebhookProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: WebhookProjectionBaseConfig<EnrichmentType, TsIdentifierType, ProjectionOptions>
): TsWebhookProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toWebhookProjectionBase(TsSnippet, config) {
    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
