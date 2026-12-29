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
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import { isPyIdentifier, type PyIdentifierType } from '@/src/PyIdentifier.ts'
import type { PyProjectionRegister } from '@/src/PyProjectionRegister.ts'

/** What an Index gets from its Python base class, on `this`. */
export interface PyIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, PyProjectionRegister {}

/**
 * The class that {@link toPyIndexBase} returns: core's statics, and a
 * constructor that gives a {@link PyIndexInstance}.
 */
export interface PyIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, PyIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): PyIndexInstance<Member, Params>
  prototype: PyIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Python Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link PySnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toPyIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, PyIdentifierType>
): PyIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, PyIdentifierType>(PySnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isPyIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
