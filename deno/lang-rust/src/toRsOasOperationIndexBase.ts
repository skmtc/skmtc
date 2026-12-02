import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type { OasOperationIndexBaseConfig, OasOperationIndexConstructorArgs } from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, type RsRegisterArgs } from '@/src/register.ts'
import { isRsIdentifier, type RsIdentifierType } from '@/src/RsIdentifier.ts'
import { toModuleFilePath } from '@/src/toModuleName.ts'

/** The kinds of declaration that an `impl` block holds: functions. */
const memberTypes: ReadonlySet<string> = new Set(['fn', 'asyncFn'])

/** An `impl` block holds functions, and nothing else. */
const acceptsMember = (identifier: IdentifierBase): boolean =>
  isRsIdentifier(identifier) && memberTypes.has(identifier.type)

/**
 * The config with no `accepts`, which is Rust's to set. It distributes
 * over the union of the config, which a plain `Omit` makes one type.
 */
type WithoutAccepts<Config> = Config extends unknown ? Omit<Config, 'accepts'> : never

/**
 * Builds the base class of a Rust Index: a type that gets one function
 * for each operation.
 *
 * Rust declares the functions of a type in an `impl` block, after the
 * type. So the Index renders its type and then the block: give
 * `definitions` to a {@link import('@/src/RsImpl.ts').RsImpl} in the
 * constructor. That array grows while the engine generates, and the block
 * reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link RsSnippet}, with Rust's
 * rule for what the block holds (functions), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 *
 * Rust compiles a file only when another file declares it as a module. So
 * the Index declares the module of its file in the `mod.rs` of the same
 * folder, and makes its name public from there.
 */
export const toRsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, RsIdentifierType>>
) => {
  return class extends toOasOperationIndexBase(RsSnippet, { ...config, accepts: acceptsMember }) {
    constructor(args: OasOperationIndexConstructorArgs<EnrichmentType>) {
      super(args)

      register(this.context, {
        modules: [{ path: this.settings.exportPath, names: [this.settings.identifier.name] }],
        destinationPath: toModuleFilePath(this.settings.exportPath)
      })
    }

    override findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, identifier =>
        isRsIdentifier(identifier) ? identifier.type : undefined
      )
    }

    register(args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath: this.settings.exportPath })
    }

    registerInto(destinationPath: string, args: RsRegisterArgs): void {
      register(this.context, { ...args, destinationPath })
    }
  }
}
