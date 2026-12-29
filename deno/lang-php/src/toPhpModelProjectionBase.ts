import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { type PhpRegisterArgs, register } from '@/src/register.ts'
import type { PhpIdentifierType } from '@/src/PhpIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { PhpProjectionRegister } from '@/src/PhpProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its PHP base class, on `this`. */
export interface PhpModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, PhpProjectionRegister {}

/**
 * The class that {@link toPhpModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link PhpModelProjectionInstance}.
 */
export interface PhpModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, PhpIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): PhpModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: PhpModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a PHP model projection.
 *
 * It is core's `toModelProjectionBase` on {@link PhpSnippet}, with two
 * register methods that take PHP's {@link PhpRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toPhpModelProjectionBase = <EnrichmentType = undefined, ProjectionOptions = undefined>(
  config: ModelProjectionBaseConfig<EnrichmentType, PhpIdentifierType, ProjectionOptions>,
): PhpModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(PhpSnippet, config) {
    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
