import { matchDefinitions, toOasOperationIndexBase } from '@skmtc/core'
import type {
  DefinitionBase,
  FindDefinitionsQuery,
  IdentifierBase,
  OasOperationIndexBaseConfig
} from '@skmtc/core'
import { KtSnippet } from './KtSnippet.ts'
import { register, type KtRegisterArgs } from './register.ts'
import { isKtIdentifier, type KtIdentifierType } from './KtIdentifier.ts'

/**
 * What a Kotlin class or interface body holds: functions and properties.
 * A nested type declaration waits for the generator that needs it.
 */
const acceptsMember = (identifier: IdentifierBase): boolean => {
  return isKtIdentifier(identifier) &&
    (identifier.type === 'fun' || identifier.type === 'override-fun' || identifier.type === 'val')
}

/**
 * The config minus `accepts`, which is Kotlin's to set. Distributes over the
 * `OasOperationFileOrIndex` union, which a plain `Omit` would flatten.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * The Kotlin veneer over core's Index projection base: an Index for a
 * class or interface body, with Kotlin's rule for what the body holds and
 * a `type` filter on its reads, and the same `register` / `registerInto` the
 * operation veneer gives.
 *
 * The subclass renders the body from `definitions`, in arrival order;
 * where they sit in the declaration is the subclass's choice.
 */
export const toKtOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, KtIdentifierType>>
) => {
  return class extends toOasOperationIndexBase(KtSnippet, { ...config, accepts: acceptsMember }) {
    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isKtIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
