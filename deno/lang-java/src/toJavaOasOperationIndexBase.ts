import { matchDefinitions, toOasOperationIndexBase } from '@skmtc/core'
import type { FindDefinitionsQuery, OasOperationIndexBaseConfig } from '@skmtc/core'
import type { DefinitionBase, IdentifierBase } from '@skmtc/core/dsl'
import { JavaSnippet } from '@/src/JavaSnippet.ts'
import { register, type JavaRegisterArgs } from '@/src/register.ts'
import { isJavaIdentifier, type JavaIdentifierType } from '@/src/JavaIdentifier.ts'

/** The Index is a class of operations, and holds methods only. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isJavaIdentifier(identifier) && identifier.type === 'method'

/**
 * The config with no `accepts`, which is Java's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * Builds the base class of a Java Index: a class that gets one method for
 * each operation.
 *
 * Java declares a method inside its class. So the Index renders its
 * members and then its methods in one body: give `definitions` to a
 * {@link import('@/src/JavaClassBody.ts').JavaClassBody} in the
 * constructor. That array grows while the engine generates, and the body
 * reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link JavaSnippet}, with
 * Java's rule for what the Index holds (methods), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 */
export const toJavaOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, JavaIdentifierType>>
) => {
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
