import { matchDefinitions, toOasOperationIndexBase } from '@skmtc/core'
import type {
  DefinitionBase,
  FindDefinitionsQuery,
  IdentifierBase,
  OasOperationIndexBaseClass,
  OasOperationIndexBaseConfig,
  OasOperationIndexConstructorArgs,
  OasOperationIndexInstance
} from '@skmtc/core'
import { PySnippet } from '@/src/PySnippet.ts'
import { register, type PyRegisterArgs } from '@/src/register.ts'
import { isPyIdentifier, type PyIdentifierType } from '@/src/PyIdentifier.ts'
import type { PyEntityType } from '@/src/createIdentifier.ts'
import type { PyProjectionRegister } from '@/src/PyProjectionRegister.ts'

/** The kinds a class body holds: methods and class attributes. */
const memberTypes: ReadonlySet<PyEntityType> = new Set(['def', 'async-def', 'variable'])

const acceptsMember = (identifier: IdentifierBase): boolean =>
  isPyIdentifier(identifier) && memberTypes.has(identifier.type)

/**
 * The config with no `accepts`, which is Python's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its Python base class, on `this`. */
export interface PyOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, PyProjectionRegister {}

/**
 * The class that {@link toPyOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link PyOasOperationIndexInstance}.
 */
export interface PyOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, PyIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): PyOasOperationIndexInstance<EnrichmentType>
  prototype: PyOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Python Index: a `class` whose body gets one
 * member for each operation.
 *
 * It is core's `toOasOperationIndexBase` on {@link PySnippet}, with
 * Python's rule for what a class body holds (`def`, `async def` and class
 * attributes), a `type` filter on `findDefinitions`, and the `register`
 * and `registerInto` of the operation base.
 *
 * The subclass renders the class from `definitions`, which grows while
 * the engine generates. Give that array to a
 * {@link import('@/src/PyBody.ts').PyBody} in the constructor: the body reads
 * it when it renders, and indents each member.
 */
export const toPyOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, PyIdentifierType>>
): PyOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(PySnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isPyIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: PyRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
