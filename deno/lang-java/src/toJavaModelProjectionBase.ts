import { toModelProjectionBase } from '@skmtc/core/toModelProjectionBase'
import type { ModelProjectionBaseConfig } from '@skmtc/core/toModelProjectionBase'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import type { JavaIdentifierType } from '@/src/JavaIdentifier.ts'
import type { ModelProjectionInstance, ModelProjectionBaseClass, ModelProjectionArgs } from '@skmtc/core/toModelProjectionBase'
import type { JavaProjectionRegister } from '@/src/JavaProjectionRegister.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** What a model projection gets from its Java base class, on `this`. */
export interface JavaModelProjectionInstance<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends ModelProjectionInstance<EnrichmentType, ProjectionOptions>, JavaProjectionRegister {}

/**
 * The class that {@link toJavaModelProjectionBase} returns: core's statics, and a
 * constructor that gives a {@link JavaModelProjectionInstance}.
 */
export interface JavaModelProjectionBaseClass<EnrichmentType = undefined, ProjectionOptions = undefined>
  extends Omit<ModelProjectionBaseClass<EnrichmentType, JavaIdentifierType, ProjectionOptions>, 'prototype'> {
  new (args: ModelProjectionArgs<EnrichmentType, ProjectionOptions>): JavaModelProjectionInstance<EnrichmentType, ProjectionOptions>
  prototype: JavaModelProjectionInstance<EnrichmentType, ProjectionOptions>
}

/**
 * Builds the base class of a Java model projection.
 *
 * It is core's `toModelProjectionBase` on {@link JavaSnippet}, with two
 * register methods that take Java's {@link JavaRegisterArgs}:
 *
 * - `register(args)` writes into the projection's own file
 *   (`settings.exportPath`).
 * - `registerInto(destinationPath, args)` writes into the file you name.
 */
export const toJavaModelProjectionBase = <
  EnrichmentType = undefined,
  ProjectionOptions = undefined
>(
  config: ModelProjectionBaseConfig<EnrichmentType, JavaIdentifierType, ProjectionOptions>
): JavaModelProjectionBaseClass<EnrichmentType, ProjectionOptions> => {
  return class extends toModelProjectionBase(JavaSnippet, config) {
    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
