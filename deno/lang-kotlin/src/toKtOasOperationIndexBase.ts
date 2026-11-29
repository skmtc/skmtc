import { toOasOperationIndexBase } from '@skmtc/core'
import type { IdentifierBase, OasOperationIndexBaseConfig } from '@skmtc/core'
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
 * The Kotlin veneer over core's Index projection base: an Index for a
 * class or interface body, with Kotlin's rule for what the body holds and
 * the same `register` / `registerInto` the operation veneer gives.
 *
 * The subclass renders the body from `definitions`, in arrival order;
 * where they sit in the declaration is the subclass's choice.
 */
export const toKtOasOperationIndexBase = <EnrichmentType = undefined>(
  config: Omit<OasOperationIndexBaseConfig<EnrichmentType, KtIdentifierType>, 'accepts'>
) => {
  return class extends toOasOperationIndexBase(KtSnippet, { ...config, accepts: acceptsMember }) {
    register(args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: KtRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
