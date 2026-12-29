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
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { register, type PhpRegisterArgs } from '@/src/register.ts'
import { isPhpIdentifier, type PhpIdentifierType } from '@/src/PhpIdentifier.ts'
import type { PhpProjectionRegister } from '@/src/PhpProjectionRegister.ts'

/** What an Index gets from its PHP base class, on `this`. */
export interface PhpIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, PhpProjectionRegister {}

/**
 * The class that {@link toPhpIndexBase} returns: core's statics, and a
 * constructor that gives a {@link PhpIndexInstance}.
 */
export interface PhpIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, PhpIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): PhpIndexInstance<Member, Params>
  prototype: PhpIndexInstance<Member, Params>
}

/**
 * Builds the base class of a PHP Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link PhpSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toPhpIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, PhpIdentifierType>
): PhpIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, PhpIdentifierType>(PhpSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isPhpIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
