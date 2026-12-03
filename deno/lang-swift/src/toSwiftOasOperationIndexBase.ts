import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { SwiftSnippet } from '@/src/SwiftSnippet.ts'
import { register, type SwiftRegisterArgs } from '@/src/register.ts'
import { isSwiftIdentifier, type SwiftIdentifierType } from '@/src/SwiftIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { SwiftProjectionRegister } from '@/src/SwiftProjectionRegister.ts'

/**
 * The body of a type holds a function, and a type that is declared
 * inside it. Swift 5.9 refuses a protocol there.
 */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isSwiftIdentifier(identifier) && identifier.type !== 'protocol'

/**
 * The config with no `accepts`, which is Swift's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Swift base class, on `this`. */
export interface SwiftOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, SwiftProjectionRegister {}

/**
 * The class that {@link toSwiftOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link SwiftOasOperationIndexInstance}.
 */
export interface SwiftOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, SwiftIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): SwiftOasOperationIndexInstance<EnrichmentType>
  prototype: SwiftOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Swift Index: a struct or a class that gets
 * one member for each operation.
 *
 * Swift declares a method inside the braces of its type. So the Index
 * renders its members in its body: give `definitions` to a
 * {@link import('@/src/SwiftMemberSet.ts').SwiftMemberSet} in the
 * constructor, as a member of a
 * {@link import('@/src/SwiftTypeBody.ts').SwiftTypeBody}. That array
 * grows while the engine generates, and the member set reads it when it
 * renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link SwiftSnippet}, with
 * Swift's rule for what a type holds, a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toSwiftOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, SwiftIdentifierType>>
): SwiftOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(SwiftSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isSwiftIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: SwiftRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
