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
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import { isJavaIdentifier, type JavaIdentifierType } from '@/src/JavaIdentifier.ts'
import type { JavaProjectionRegister } from '@/src/JavaProjectionRegister.ts'

/** What an Index gets from its Java base class, on `this`. */
export interface JavaIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, JavaProjectionRegister {}

/**
 * The class that {@link toJavaIndexBase} returns: core's statics, and a
 * constructor that gives a {@link JavaIndexInstance}.
 */
export interface JavaIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, JavaIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): JavaIndexInstance<Member, Params>
  prototype: JavaIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Java Index: a definition that holds other
 * definitions, such as a class with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link JavaSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toJavaIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, JavaIdentifierType>
): JavaIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, JavaIdentifierType>(JavaSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isJavaIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
