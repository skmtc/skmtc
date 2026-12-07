import invariant from 'tiny-invariant'
import type { CliField } from './CliField.ts'

/** The option names every command, or the program, already uses (spec R15). */
export const BUILT_IN_OPTIONS: readonly string[] = [
  'help',
  'body',
  'content-type',
  'dry-run',
  'force',
  'schema',
  'base-url',
]

/** Arguments for {@link OptionNames}. */
type OptionNamesArgs = {
  /** The command's option fields, query parameters before header parameters. */
  fields: CliField[]
  /** Names already taken: the built-in options and the context options. */
  reserved: readonly string[]
}

/**
 * The long name of each option, after the clash rules (spec R15). A name that
 * is taken gets its location as a suffix: `--force-query`, `--accept-header`.
 * Query fields come first, so a header that has a query option's name gets
 * `-header`. A name set by an override must not clash: that fails the
 * command, so the override can be fixed.
 */
export class OptionNames {
  byField: Map<CliField, string>

  constructor({ fields, reserved }: OptionNamesArgs) {
    const taken = new Set(reserved)

    this.byField = new Map(fields.map((field) => {
      const proposed = field.name.kebab
      const free = taken.has(proposed) ? `${proposed}-${field.location}` : proposed

      invariant(
        !(field.named && free !== proposed),
        `the option name '${proposed}' of parameter '${field.wireName}' is already taken`,
      )
      invariant(!taken.has(free), `the option names '${proposed}' and '${free}' are both taken`)

      taken.add(free)

      return [field, free]
    }))
  }
}
