import { hasWorkspaceAnchor, toWorkspacePath } from '@skmtc/core'
import { isPyIdentifierName, pyKeywords } from '@/src/keywords.ts'

/** Arguments for {@link toModuleName}. */
export type ToModuleNameArgs = {
  /** The file the import is written in. */
  destinationPath: string
  /** The module as registered: an export path (`@/…`) or a dotted module. */
  module: string
}

/**
 * The module an import in `destinationPath` is written with.
 *
 * A dotted module (`typing`, `pydantic`) is written as it is. An export
 * path is a file of the project, and is written as a relative import from
 * the package of the importing file:
 *
 * - `@/petstore/types/pet.py` from `@/petstore/types/owner.py` → `.pet`
 * - `@/petstore/types/pet.py` from `@/petstore/resources/pets.py` → `..types.pet`
 * - `@/petstore/types/__init__.py` from `@/petstore/client.py` → `.types`
 *
 * Each folder and file name of an export path is a part of a module name,
 * so each must be a Python identifier. A path that cannot be a module
 * throws.
 *
 * @throws {Error} When a part of an export path is not a Python identifier
 *   or is a keyword
 */
export const toModuleName = ({ destinationPath, module }: ToModuleNameArgs): string => {
  if (!hasWorkspaceAnchor(module)) {
    return module
  }

  const target = toModuleParts(module)
  const importerPackage = toPackageParts(destinationPath)

  const shared = toSharedLength(importerPackage, target)

  return `${'.'.repeat(importerPackage.length - shared + 1)}${target.slice(shared).join('.')}`
}

/** The parts of the package that holds the file at `path`: its folders. */
const toPackageParts = (path: string): string[] => toWorkspacePath(path).split('/').slice(0, -1)

/**
 * The parts of the module that the file at `path` is: its folders and its
 * name with no `.py`. An `__init__.py` is the module of its folder.
 */
export const toModuleParts = (path: string): string[] => {
  const parts = toWorkspacePath(path).replace(/\.py$/, '').split('/')

  const named = parts.at(-1) === '__init__' ? parts.slice(0, -1) : parts

  named.forEach(part => {
    if (!isPyIdentifierName(part) || pyKeywords.has(part)) {
      throw new Error(
        `Export path '${path}' cannot be a Python module: '${part}' is not a valid module name. ` +
          toRepair(part)
      )
    }
  })

  return named
}

/** What to change for a part that cannot be a module name. */
const toRepair = (part: string): string =>
  part.includes('.')
    ? `Python reads each dot in a file name as a package. A file such as 'pet.generated.py' ` +
      `has this fault: set settings.generatedSuffix to "" in skmtc.config.json.`
    : `Make each part of the path with sanitizeIdentifier(snakeCase(name)) in toExportPath.`

/** How many leading parts two module paths have in common. */
const toSharedLength = (first: string[], second: string[]): number => {
  const firstDifference = first.findIndex((part, index) => part !== second[index])

  return firstDifference === -1 ? first.length : firstDifference
}
