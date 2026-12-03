import { basename } from '@std/path/posix/basename'
import { isPlainAtom } from '@/src/keywords.ts'

/**
 * The module that the file at `path` is: the name of the file with no
 * `.erl`. The Erlang compiler refuses a module whose name is not the name
 * of its file.
 *
 * @throws {Error} When the file is not an `.erl` file, or when its name is
 *   not one that Erlang reads as an atom with no quotes
 */
export const toModuleName = (path: string): string => {
  const fileName = basename(path)

  if (!fileName.endsWith('.erl')) {
    throw new Error(
      `Export path '${path}' cannot be an Erlang module: the file of a module ends in '.erl'. ` +
        `Change the path in toExportPath.`,
    )
  }

  const name = fileName.slice(0, -'.erl'.length)

  if (!isPlainAtom(name)) {
    throw new Error(
      `Export path '${path}' cannot be an Erlang module: the name of the file is the name of ` +
        `the module, and '${name}' is not a plain atom (a lower-case letter, then letters, ` +
        `digits and '_'). ${toRepair(name)}`,
    )
  }

  return name
}

/** What to change for a file name that cannot be a module name. */
const toRepair = (name: string): string =>
  name.includes('.')
    ? `A file such as 'pet.generated.erl' has this fault: set settings.generatedSuffix to "" ` +
      `in skmtc.config.json.`
    : `Make the name with new ErlangName(name).toAtom() in toExportPath.`
