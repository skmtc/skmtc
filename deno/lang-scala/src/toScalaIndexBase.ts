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
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import { isScalaIdentifier, type ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'
import type { ScalaProjectionRegister } from '@/src/ScalaProjectionRegister.ts'

/** What an Index gets from its Scala base class, on `this`. */
export interface ScalaIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, ScalaProjectionRegister {}

/**
 * The class that {@link toScalaIndexBase} returns: core's statics, and a
 * constructor that gives a {@link ScalaIndexInstance}.
 */
export interface ScalaIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, ScalaIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): ScalaIndexInstance<Member, Params>
  prototype: ScalaIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Scala Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link ScalaSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toScalaIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, ScalaIdentifierType>
): ScalaIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, ScalaIdentifierType>(ScalaSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isScalaIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
