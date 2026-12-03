import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { OasOperationIndexBaseConfig } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { CsSnippet } from '@/src/CsSnippet.ts'
import { type CsRegisterArgs, register } from '@/src/register.ts'
import { type CsIdentifierType, isCsIdentifier } from '@/src/CsIdentifier.ts'
import type { OasOperationIndexInstance, OasOperationIndexBaseClass, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { CsProjectionRegister } from '@/src/CsProjectionRegister.ts'

/** A class Index holds methods, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isCsIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is C#'s to set. It distributes over
 * the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/** What an Index projection gets from its C# base class, on `this`. */
export interface CsOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, CsProjectionRegister {}

/**
 * The class that {@link toCsOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link CsOasOperationIndexInstance}.
 */
export interface CsOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, CsIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): CsOasOperationIndexInstance<EnrichmentType>
  prototype: CsOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a C# Index: a class that gets one method for
 * each operation.
 *
 * C# declares a method inside its class. So the Index renders its members
 * in its body: give `definitions` to a
 * {@link import('@/src/CsClassValue.ts').CsClassValue} in the constructor.
 * That array grows while the engine generates, and the class reads it
 * when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link CsSnippet}, with C#'s
 * rule for what the class holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toCsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, CsIdentifierType>>
): CsOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(CsSnippet, {
    ...config,
    accepts: acceptsMember
  }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isCsIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: CsRegisterArgs): void {
      register(this.context, {
        ...args,
        destinationPath: this.settings.exportPath
      })
    }

    registerInto(destinationPath: string, args: CsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
