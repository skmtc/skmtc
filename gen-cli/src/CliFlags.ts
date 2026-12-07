import type { GenerateContextType } from '@skmtc/core'
import { List, TsSnippet } from '@skmtc/lang-typescript'

/** Arguments for {@link CliShortFlag}. */
type CliShortFlagArgs = {
  context: GenerateContextType
  /** One letter. */
  letter: string
}

/** `-z`: the short form of an option. */
class CliShortFlag extends TsSnippet {
  letter: string

  constructor({ context, letter }: CliShortFlagArgs) {
    super({ context })

    this.letter = letter
  }

  override toString(): string {
    return `-${this.letter}`
  }
}

/** Arguments for {@link CliLongFlag}. */
type CliLongFlagArgs = {
  context: GenerateContextType
  /** The long name, in kebab-case. */
  cliName: string
}

/** `--zone`: the long form of an option. */
class CliLongFlag extends TsSnippet {
  cliName: string

  constructor({ context, cliName }: CliLongFlagArgs) {
    super({ context })

    this.cliName = cliName
  }

  override toString(): string {
    return `--${this.cliName}`
  }
}

/** `<value>`: the option takes a value. */
class CliPlaceholder extends TsSnippet {
  override toString(): string {
    return '<value>'
  }
}

/** Arguments for {@link CliFlags}. */
type CliFlagsArgs = {
  context: GenerateContextType
  /** The long name, in kebab-case. */
  cliName: string
  /** One letter, or `undefined` for no short form. */
  short: string | undefined
  /** Whether the option takes a value. A boolean flag does not. */
  takesValue: boolean
}

/** `-z, --zone <value>`: the flags string of a commander option, without its quotes. */
export class CliFlags extends TsSnippet {
  flags: List<(List<(CliShortFlag | CliLongFlag)[], ', ', 'none'> | CliPlaceholder)[], ' ', 'none'>

  constructor({ context, cliName, short, takesValue }: CliFlagsArgs) {
    super({ context })

    const names = new List([
      short === undefined ? undefined : new CliShortFlag({ context, letter: short }),
      new CliLongFlag({ context, cliName }),
    ], { separator: ', ', bookends: 'none' })

    this.flags = new List([names, takesValue ? new CliPlaceholder({ context }) : undefined], {
      separator: ' ',
      bookends: 'none',
    })
  }

  override toString(): string {
    return `${this.flags}`
  }
}
