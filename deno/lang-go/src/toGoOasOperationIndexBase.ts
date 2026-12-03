import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import { GoSnippet } from '@/src/GoSnippet.ts'
import { register, type GoRegisterArgs } from '@/src/register.ts'
import { isGoIdentifier, type GoIdentifierType } from '@/src/GoIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'

/** A type holds methods, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isGoIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is Go's to set. It distributes over
 * the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Go base class, on `this`. */
export interface GoOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, GoProjectionRegister {}

/**
 * The class that {@link toGoOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link GoOasOperationIndexInstance}.
 */
export interface GoOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, GoIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): GoOasOperationIndexInstance<EnrichmentType>
  prototype: GoOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Go Index: a type that gets one method for
 * each operation.
 *
 * Go declares a method outside its type, at the top level of the file.
 * So the Index renders its type and then its methods, one after the
 * other: give `definitions` to a
 * {@link import('@/src/GoMethodSet.ts').GoMethodSet} in the constructor.
 * That array grows while the engine generates, and the method set reads it
 * when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link GoSnippet}, with Go's
 * rule for what a type holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toGoOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, GoIdentifierType>>
): GoOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(GoSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isGoIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
