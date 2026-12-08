/**
 * `skmtc api @account/slug <command> …` names the API before the command.
 * Cliffy cannot parse a value before a subcommand, so before it parses, the
 * ref moves after the subcommand as `--api <ref>`, the form scripts already
 * use.
 */

/** How the help and the printed commands show the API ref. */
export const API_REF_PLACEHOLDER = '<@account/slug>'

export type ApiRefArguments =
  | { type: 'parsed'; args: string[] }
  | { type: 'conflict'; message: string }

/** The values of `--api <ref>` and `--api=<ref>` in `args`, up to a `--`. */
const toApiOptionValues = (args: string[]): string[] => {
  const end = args.indexOf('--')
  const options = end === -1 ? args : args.slice(0, end)

  return options.flatMap((arg, index) => {
    if (arg === '--api') {
      const value = options[index + 1]
      return value === undefined ? [] : [value]
    }
    return arg.startsWith('--api=') ? [arg.slice('--api='.length)] : []
  })
}

/** Whether `args` has `-h` or `--help` before any `--`. */
const toAsksForHelp = (args: string[]): boolean => {
  const end = args.indexOf('--')
  const options = end === -1 ? args : args.slice(0, end)
  return options.includes('-h') || options.includes('--help')
}

/**
 * The number of subcommand words at `start`: `publish`, `link` or `source`,
 * and `source set`, an older form of `publish <url>`.
 */
const toSubcommandLength = (args: string[], start: number): number => {
  const word = args[start]
  if (word === undefined || word.startsWith('-')) return 0
  return word === 'source' && args[start + 1] === 'set' ? 2 : 1
}

/**
 * Move the word after `api` to `--api <word>` right after the subcommand
 * when the word starts with `@`, so that no option before it reads it as
 * its value. Any other word, such as `publish`, stays where it is. With no
 * subcommand the ref is dropped, and `api` prints its usage; with `--help`
 * it is dropped too, as help needs no API. A ref given
 * again with `--api` and the same value is given once; with a different
 * value it is a conflict.
 */
export const toApiRefArguments = (args: string[]): ApiRefArguments => {
  const commandIndex = args.findIndex(arg => !arg.startsWith('-'))
  const ref = args[commandIndex + 1]

  if (commandIndex === -1 || args[commandIndex] !== 'api' || !ref?.startsWith('@')) {
    return { type: 'parsed', args }
  }

  const rest = args.toSpliced(commandIndex + 1, 1)
  const flagged = toApiOptionValues(rest.slice(commandIndex + 1))
  const different = flagged.find(value => value !== ref)

  if (different !== undefined) {
    return {
      type: 'conflict',
      message: `the API is given twice with different values: ${ref} after \`api\`, and --api ${different}. Give it once.`
    }
  }

  const subcommandLength = toSubcommandLength(rest, commandIndex + 1)

  // Cliffy's help option stands alone, so an added --api would make it fail.
  if (flagged.length > 0 || subcommandLength === 0 || toAsksForHelp(rest)) {
    return { type: 'parsed', args: rest }
  }

  return {
    type: 'parsed',
    args: rest.toSpliced(commandIndex + 1 + subcommandLength, 0, '--api', ref)
  }
}
