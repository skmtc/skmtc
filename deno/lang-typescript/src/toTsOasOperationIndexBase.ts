import { toOasOperationIndexBase } from '@skmtc/core'
import type {
  DefinitionBase,
  FindDefinitionsQuery,
  IdentifierBase,
  OasOperationIndexInstance,
  OasOperationIndexBaseClass,
  OasOperationIndexBaseConfig,
  OasOperationIndexConstructorArgs
} from '@skmtc/core'
import type { TsProjectionRegister } from '@/src/TsProjectionRegister.ts'
import { matchDefinitions } from '@skmtc/core'
import { TsSnippet } from '@/src/TsSnippet.ts'
import { register, type TsRegisterArgs } from '@/src/register.ts'
import { TsIdentifier, type TsIdentifierType } from '@/src/TsIdentifier.ts'
import { isMemberType } from '@/src/createIdentifier.ts'

/** What a TypeScript class body holds: properties and methods. */
const acceptsMember = (identifier: IdentifierBase): boolean => {
  return identifier instanceof TsIdentifier && isMemberType(identifier.type)
}

/**
 * The config minus `accepts`, which TypeScript's to set. Distributes over the
 * `OasOperationFileOrIndex` union, which a plain `Omit` would flatten.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * What an Index projection gets from its TypeScript base class, on `this`.
 *
 * Here, `findDefinitions` matches on `name` and on `type`. In core it can
 * match on `name` only.
 */
export interface TsOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, TsProjectionRegister {}

/**
 * The class that {@link toTsOasOperationIndexBase} returns: core's statics, and
 * a constructor that gives a {@link TsOasOperationIndexInstance}.
 */
export interface TsOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, TsIdentifierType>, 'prototype'> {
  new (
    args: OasOperationIndexConstructorArgs<EnrichmentType>
  ): TsOasOperationIndexInstance<EnrichmentType>
  prototype: TsOasOperationIndexInstance<EnrichmentType>
}

/**
 * The TypeScript veneer over core's Index projection base: an Index for a
 * class body, with TypeScript's rule for what the body holds, a `type`
 * filter on its reads, and the same `register` / `registerInto` the
 * operation veneer gives.
 *
 * The subclass renders the body from `definitions`, in arrival order.
 */
export const toTsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, TsIdentifierType>>
): TsOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(TsSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        identifier instanceof TsIdentifier ? identifier.type : undefined
      )
    }

    register(args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: TsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
