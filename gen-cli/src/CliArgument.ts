import type { GenerateContextType } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliField } from './CliField.ts'
import { type CliValue, CliValueChoice } from './CliValue.ts'

/** Arguments for {@link CliUsage}. */
type CliUsageArgs = {
  context: GenerateContextType
  /** The positional's name, in kebab-case. */
  cliName: string
  required: boolean
  /** Whether it takes the rest of the arguments, as a list (spec R17d): `<domains...>`. */
  variadic: boolean
}

/** `<database-id>` when required, `[page]` when optional; `...` after the name when it takes the rest. */
class CliUsage extends TsSnippet {
  cliName: string
  required: boolean
  variadic: boolean

  constructor({ context, cliName, required, variadic }: CliUsageArgs) {
    super({ context })

    this.cliName = cliName
    this.required = required
    this.variadic = variadic
  }

  override toString(): string {
    const name = `${this.cliName}${this.variadic ? '...' : ''}`

    return this.required ? `<${name}>` : `[${name}]`
  }
}

/** Arguments for {@link CliArgument}. */
type CliArgumentArgs = {
  context: GenerateContextType
  field: CliField
  /** The command file. */
  destinationPath: string
}

/**
 * `.addArgument(new Argument('<database-id>', "..."))`: one positional. A
 * path parameter is required. A query parameter made positional by its
 * override is optional unless it is required.
 */
export class CliArgument extends TsSnippet {
  field: CliField
  usage: CliUsage
  /** How the positional reads its value: its kind, and `.choices(...)` or `.argParser(...)` when it needs one. */
  value: CliValue

  constructor({ context, field, destinationPath }: CliArgumentArgs) {
    super({ context })

    this.field = field
    this.value = new CliValueChoice({ context, destinationPath, field }).value

    // A list positional takes the rest of the arguments, as cf's `<domains...>`.
    const variadic = this.value.kind === 'list'

    this.usage = new CliUsage({ context, cliName: field.name.kebab, required: field.required, variadic })

    this.register({ imports: { commander: ['Argument'] }, destinationPath })
  }

  override toString(): string {
    return `.addArgument(new Argument('${this.usage}', ${
      JSON.stringify(`${this.field.description}`)
    })${this.value.call})`
  }
}
