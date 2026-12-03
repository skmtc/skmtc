import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { ScalaSnippet } from '@/src/ScalaSnippet.ts'
import { register, type ScalaRegisterArgs } from '@/src/register.ts'
import { isScalaIdentifier, type ScalaIdentifierType } from '@/src/ScalaIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { ScalaProjectionRegister } from '@/src/ScalaProjectionRegister.ts'

/** The body of a class holds methods. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isScalaIdentifier(identifier) && identifier.type === 'def'

/**
 * The config with no `accepts`, which is Scala's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Scala base class, on `this`. */
export interface ScalaOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, ScalaProjectionRegister {}

/**
 * The class that {@link toScalaOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link ScalaOasOperationIndexInstance}.
 */
export interface ScalaOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, ScalaIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): ScalaOasOperationIndexInstance<EnrichmentType>
  prototype: ScalaOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Scala Index: a class that gets one method
 * for each operation.
 *
 * Scala declares a method in the body of its class, one level deeper. So
 * the Index renders its parameters and then its methods: give
 * `definitions` to a {@link import('@/src/ScalaClass.ts').ScalaClass} in
 * the constructor. That array grows while the engine generates, and the
 * class reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link ScalaSnippet}, with
 * Scala's rule for what this Index holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toScalaOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, ScalaIdentifierType>>,
): ScalaOasOperationIndexBaseClass<EnrichmentType> => {
  return class
    extends toOasOperationIndexBase(ScalaSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(
        this.definitions,
        query,
        (identifier) => isScalaIdentifier(identifier) ? identifier.type : undefined,
      )
    }

    register(args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: ScalaRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
