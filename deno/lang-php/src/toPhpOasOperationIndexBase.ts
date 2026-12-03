import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { type PhpRegisterArgs, register } from '@/src/register.ts'
import { isPhpIdentifier, type PhpIdentifierType } from '@/src/PhpIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { PhpProjectionRegister } from '@/src/PhpProjectionRegister.ts'

/** The body of a class that an Index fills holds methods, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isPhpIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is PHP's to set. It distributes over
 * the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its PHP base class, on `this`. */
export interface PhpOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, PhpProjectionRegister {}

/**
 * The class that {@link toPhpOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link PhpOasOperationIndexInstance}.
 */
export interface PhpOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, PhpIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): PhpOasOperationIndexInstance<EnrichmentType>
  prototype: PhpOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a PHP Index: a class that gets one method for
 * each operation.
 *
 * PHP declares a method inside the braces of its class. So the Index
 * renders its methods as members of its body: give `definitions` to a
 * {@link import('@/src/PhpMethodSet.ts').PhpMethodSet} in the constructor,
 * as the one member of a
 * {@link import('@/src/PhpClassValue.ts').PhpClassValue}. That array grows
 * while the engine generates, and the method set reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link PhpSnippet}, with PHP's
 * rule for what the Index holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toPhpOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, PhpIdentifierType>>,
): PhpOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(PhpSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(
        this.definitions,
        query,
        (identifier) => isPhpIdentifier(identifier) ? identifier.type : undefined,
      )
    }

    register(args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PhpRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
