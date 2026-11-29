import { toOasOperationIndexBase } from '@skmtc/core'
import type { DefinitionBase, FindDefinitionsQuery, IdentifierBase, OasOperationIndexBaseConfig } from '@skmtc/core'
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
 * The TypeScript veneer over core's Index projection base: an Index for a
 * class body, with TypeScript's rule for what the body holds, a `type`
 * filter on its reads, and the same `register` / `registerInto` the
 * operation veneer gives.
 *
 * The subclass renders the body from `definitions`, in arrival order.
 */
export const toTsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, TsIdentifierType>>
) => {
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
