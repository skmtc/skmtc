import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { toIndexBase } from '@skmtc/core/toIndexBase'
import type {
  IndexBaseClass,
  IndexBaseConfig,
  IndexConstructorArgs,
  IndexInstance
} from '@skmtc/core/toIndexBase'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { GoSnippet } from '@/src/GoSnippet.ts'
import { register, type GoRegisterArgs } from '@/src/register.ts'
import { isGoIdentifier, type GoIdentifierType } from '@/src/GoIdentifier.ts'
import type { GoProjectionRegister } from '@/src/GoProjectionRegister.ts'

/** What an Index gets from its Go base class, on `this`. */
export interface GoIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, GoProjectionRegister {}

/**
 * The class that {@link toGoIndexBase} returns: core's statics, and a
 * constructor that gives a {@link GoIndexInstance}.
 */
export interface GoIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, GoIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): GoIndexInstance<Member, Params>
  prototype: GoIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Go Index: a definition that holds other
 * definitions, such as the type of a service with its methods.
 *
 * It is core's `toIndexBase` on {@link GoSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toGoIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, GoIdentifierType>
): GoIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, GoIdentifierType>(GoSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isGoIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: GoRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
