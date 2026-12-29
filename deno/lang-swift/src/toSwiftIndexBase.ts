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
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import { isSwiftIdentifier, type SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'
import type { SwiftProjectionRegister } from '@/src/SwiftProjectionRegister.ts'

/** What an Index gets from its Swift base class, on `this`. */
export interface SwiftIndexInstance<Member extends GeneratedValue, Params = undefined>
  extends IndexInstance<Member, Params>, SwiftProjectionRegister {}

/**
 * The class that {@link toSwiftIndexBase} returns: core's statics, and a
 * constructor that gives a {@link SwiftIndexInstance}.
 */
export interface SwiftIndexBaseClass<Member extends GeneratedValue, Params = undefined>
  extends Omit<IndexBaseClass<Member, Params, SwiftIdentifierType>, 'prototype'> {
  new (args: IndexConstructorArgs<Params>): SwiftIndexInstance<Member, Params>
  prototype: SwiftIndexInstance<Member, Params>
}

/**
 * Builds the base class of a Swift Index: a definition that holds other
 * definitions, such as a type with a method for each operation.
 *
 * It is core's `toIndexBase` on {@link SwiftSnippet}, with a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of a projection.
 */
export const toSwiftIndexBase = <Member extends GeneratedValue, Params = undefined>(
  config: IndexBaseConfig<Params, SwiftIdentifierType>
): SwiftIndexBaseClass<Member, Params> => {
  return class extends toIndexBase<Member, Params, SwiftIdentifierType>(SwiftSnippet, config) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isSwiftIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: WorkspacePath, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
