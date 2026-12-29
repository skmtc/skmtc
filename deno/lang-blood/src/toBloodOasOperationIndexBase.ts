import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import { BloodSnippet } from '@/src/BloodSnippet.ts'
import { register, type BloodRegisterArgs } from '@/src/register.ts'
import { isBloodIdentifier, type BloodIdentifierType } from '@/src/BloodIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { BloodProjectionRegister } from '@/src/BloodProjectionRegister.ts'

/** A service holds functions, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isBloodIdentifier(identifier) && identifier.type === 'fn'

/**
 * The config with no `accepts`, which is Blood's to set. It distributes over
 * the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Blood base class, on `this`. */
export interface BloodOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, BloodProjectionRegister {}

/**
 * The class that {@link toBloodOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link BloodOasOperationIndexInstance}.
 */
export interface BloodOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, BloodIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): BloodOasOperationIndexInstance<EnrichmentType>
  prototype: BloodOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Blood Index: a service that gets one function
 * for each operation.
 *
 * Give `definitions` to a {@link import('@/src/BloodBlock.ts').BloodBlock}
 * in the constructor. That array grows while the engine generates, and the
 * block reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link BloodSnippet}, with
 * Blood's rule for what a service holds (functions), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toBloodOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, BloodIdentifierType>>
): BloodOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(BloodSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isBloodIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: BloodRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
