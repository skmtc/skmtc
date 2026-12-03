import { matchDefinitions } from '@skmtc/core/CodeFileBase'
import { toOasOperationIndexBase } from '@skmtc/core/toOasOperationIndexBase'
import type { FindDefinitionsQuery } from '@skmtc/core/CodeFileBase'
import type {
  OasOperationIndexBaseClass,
  OasOperationIndexBaseConfig,
  OasOperationIndexConstructorArgs,
  OasOperationIndexInstance
} from '@skmtc/core/toOasOperationIndexBase'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { IdentifierBase } from '@skmtc/core/IdentifierBase'
import { RsSnippet } from '@/src/RsSnippet.ts'
import { register, registerModule, type RsRegisterArgs } from '@/src/register.ts'
import { isRsIdentifier, type RsIdentifierType } from '@/src/RsIdentifier.ts'
import type { RsProjectionRegister } from '@/src/RsProjectionRegister.ts'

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

/** What an Index projection gets from its Rust base class, on `this`. */
export interface RsOasOperationIndexInstance<EnrichmentType = undefined>
  extends OasOperationIndexInstance<EnrichmentType>, RsProjectionRegister {}

/**
 * The class that {@link toRsOasOperationIndexBase} returns: core's statics, and a
 * constructor that gives a {@link RsOasOperationIndexInstance}.
 */
export interface RsOasOperationIndexBaseClass<EnrichmentType = undefined>
  extends Omit<OasOperationIndexBaseClass<EnrichmentType, RsIdentifierType>, 'prototype'> {
  new (args: OasOperationIndexConstructorArgs<EnrichmentType>): RsOasOperationIndexInstance<EnrichmentType>
  prototype: RsOasOperationIndexInstance<EnrichmentType>
}

/**
 * Builds the base class of a Rust Index: an `impl` block that gets one
 * function for each operation.
 *
 * Rust declares the functions of a type in an `impl` block, and the block
 * can be in another file than the type. So the Index is the block:
 * return `{ type: 'impl', typeName: 'client::Client' }` from
 * `toIdentifierType`, and render `definitions` in a
 * {@link import('@/src/RsBlock.ts').RsBlock}. That array grows while the
 * engine generates, and the block reads it when it renders.
 *
 * It is core's `toOasOperationIndexBase` on {@link RsSnippet}, with Rust's
 * rule for what the block holds (functions), a `type` filter on
 * `findDefinitions`, and the `register` and `registerInto` of the
 * operation base.
 *
 * Rust compiles a file only when another file declares it as a module. So
 * the Index declares the module of its file in the `mod.rs` of the same
 * folder. A block has no name, so the folder makes no name public from it.
 */
export const toRsOasOperationIndexBase = <EnrichmentType = undefined>(
  config: WithoutAccepts<OasOperationIndexBaseConfig<EnrichmentType, RsIdentifierType>>
): RsOasOperationIndexBaseClass<EnrichmentType> => {
  return class extends toOasOperationIndexBase(RsSnippet, { ...config, accepts: acceptsMember }) {
    constructor(args: OasOperationIndexConstructorArgs<EnrichmentType>) {
      super(args)

      registerModule(this.context, { path: this.settings.exportPath, names: [] })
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
