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
import { KtSnippet } from './KtSnippet.ts'
import { register, type KtRegisterArgs } from './register.ts'
import { isKtIdentifier, type KtIdentifierType } from './KtIdentifier.ts'
import type { KtProjectionRegister } from './KtProjectionRegister.ts'

/** What an Index gets from its Kotlin base class, on `this`. */
export interface KtIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, KtProjectionRegister {}

/**
 * The class that {@link toKtIndexBase} returns: core's statics, and a
 * constructor that gives a {@link KtIndexInstance}.
 */
export interface KtIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, KtIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): KtIndexInstance<Member, Params>
  prototype: KtIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Kotlin Index: a definition that holds other
 * definitions, such as a type with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link KtSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toKtIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, KtIdentifierType>
): KtIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, KtIdentifierType>(KtSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isKtIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
