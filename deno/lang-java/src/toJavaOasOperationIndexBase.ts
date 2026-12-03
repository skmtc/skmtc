import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import { isJavaIdentifier, type JavaIdentifierType } from '@/src/JavaIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { JavaProjectionRegister } from '@/src/JavaProjectionRegister.ts'

/** The Index is a class of operations, and holds methods only. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isJavaIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is Java's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Java base class, on `this`. */
export interface JavaOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, JavaProjectionRegister {}

/**
 * The class that {@link toJavaOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link JavaOasOperationIndexInstance}.
 */
export interface JavaOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, JavaIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): JavaOasOperationIndexInstance<EnrichmentType>
  prototype: JavaOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Java Index: a class that gets one method for
 * each operation.
 *
 * Java declares a method inside its class. So the Index renders its
 * members and then its methods in one body: give `definitions` to the
 * `members` of a {@link import('@/src/JavaClass.ts').JavaClass} in the
 * constructor. That array grows while the engine generates, and the
 * class reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link JavaSnippet}, with
 * Java's rule for what the Index holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toJavaOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, JavaIdentifierType>>
): JavaOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(JavaSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isJavaIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: JavaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
