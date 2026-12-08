/**
 * `skmtc api @account/slug <command> …` names the API before the command.
 * Cliffy cannot parse a value before a subcommand, so before it parses, the
 * ref moves to the end as `--api <ref>`, the form scripts already use.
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

/**
 * Move the word after `api` to the end of `args` as `--api <word>` when it
 * starts with `@`. Any other word, such as `publish`, stays where it is.
 * A ref given again with `--api` and the same value is given once; with a
 * different value it is a conflict.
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

  if (flagged.length > 0) {
    return { type: 'parsed', args: rest }
  }

  const end = rest.indexOf('--')

  return {
    type: 'parsed',
    args: end === -1 ? [...rest, '--api', ref] : rest.toSpliced(end, 0, '--api', ref)
  }
}
