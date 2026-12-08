import type { OasOperation } from '@skmtc/core'
import type { Availability, ParameterOverride, PropertyOverride } from './enrichments.ts'
import { ForgeExtensions } from './ForgeExtensions.ts'
import { OperationVendorExtensions } from './VendorExtensions.ts'

/** Arguments for {@link CommandDocument}. */
type CommandDocumentArgs = {
  /** The operation the command calls. */
  operation: OasOperation
  /** The operation's own extensions, or the keys of one `x-forge-aliases` entry. */
  extensionFields: Readonly<Record<string, unknown>>
}

/**
 * What the document says about one command: the keys of an Operation Object,
 * or of one `x-forge-aliases` entry, which has the same keys. For each
 * setting the `x-forge-*` key wins over the `x-fern-*` key that Forge maps to
 * it (spec R0).
 *
 * It is the one reader of these keys. The entry builds one for each
 * operation, and the enrichment defaults are written from it.
 */
export class CommandDocument {
  group: string[] | undefined
  name: string | undefined
  hidden: boolean | undefined
  availability: Availability | undefined
  /** The confirmation sentence. */
  confirm: string | undefined
  epilogue: string | undefined
  /** The `x-forge-params` entries that name a parameter, by wire name. */
  parameters: Record<string, ParameterOverride>
  /** The `x-forge-params` entries that name no parameter: each is the override of the body property it names (spec R17d). */
  properties: Record<string, PropertyOverride>
  /** One for each `x-forge-aliases` entry that is a command (spec R3a). `undefined` when the operation has no aliases. */
  aliases: CommandDocument[] | undefined
  /** A sentence for each value left out: the command logs it as a warning. */
  problems: string[]

  constructor({ operation, extensionFields }: CommandDocumentArgs) {
    const forge = new ForgeExtensions({ extensionFields })
    const vendor = new OperationVendorExtensions({ extensionFields })
    const parameterNames = operation.toParams().map(({ name }) => name)
    const overrides = Object.entries(forge.parameters)

    this.group = forge.group ?? vendor.group
    this.name = forge.name ?? vendor.name
    this.hidden = forge.hidden
    this.availability = forge.availability ?? vendor.availability
    this.confirm = forge.confirm
    this.epilogue = forge.epilogue
    this.parameters = Object.fromEntries(overrides.filter(([name]) => parameterNames.includes(name)))
    this.properties = Object.fromEntries(overrides.filter(([name]) => !parameterNames.includes(name)))
    // As Forge: an entry without a group or a name is no command.
    this.aliases = forge.aliases
      ?.map((entry) => new CommandDocument({ operation, extensionFields: entry }))
      .filter(({ group = [], name = '' }) => group.length > 0 && name !== '')
    this.problems = forge.problems
  }
}
