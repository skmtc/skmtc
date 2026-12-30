import {
  hasWorkspaceAnchor,
  type ImportSettings,
  isUnderRoot,
  matchPackage,
  type ModulePackage,
  type PackageMatch,
  toWorkspacePath
} from '@skmtc/core'
import { toAliasPath } from '@/src/toAliasPath.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** The end of a `moduleName` that names each file of the package root. */
const FILE_WILDCARD = '/*'

/**
 * Arguments for the {@link toImportModule} function.
 */
export type ToImportModuleArgs = {
  /** The path of the file that will contain the import */
  destinationPath: WorkspacePath
  /** The module being imported: an export path or a module specifier */
  module: string
  /** Package configuration for path resolution */
  packages: ModulePackage[] | undefined
}

/**
 * The module an import is written with, based on package configuration.
 *
 * Decides how an import of `module` is written in the file at
 * `destinationPath`:
 *
 * - **no package contains the target** → `module` as given. That covers a
 *   bare specifier (`zod`, `@tanstack/query`) and, for an importer outside
 *   every package too, the workspace-root `@/models/User.ts` a generator
 *   wrote — the consumer's `tsconfig` maps that `@/` to `basePath`. An
 *   importer *inside* a package cannot write that: its `@/` is the package
 *   root, so the target's folder must be a package root as well.
 * - **importer and target in the same package** → `@/` relative to the
 *   package root ({@link toAliasPath}).
 * - **importer outside the package** → the package's `moduleName`. A
 *   `moduleName` that ends with `/*` names each file: the `*` is the file's
 *   path below the root, without its last extension. It is the `./*` pattern
 *   of a `package.json` `exports` map, so no barrel is needed. A directory
 *   import of the root itself is the name without `/*`.
 *
 * Package roots may nest. A nested root is a **subpath export** of the
 * package that contains it: files under it share the outer package's `@`
 * alias, and a file outside the package imports them by the nested root's
 * `moduleName` — `@company/sdk/models` rather than `@company/sdk`. So the
 * outermost root containing the target decides whether an import is
 * intra-package, and the innermost decides what an outside importer writes
 * ({@link matchPackage}). The order of `packages` does not matter, and neither
 * does path spelling: `@/packages/sdk`, `./packages/sdk/` and `packages/sdk`
 * are one root.
 *
 * @throws {Error} When the target sits in a package the importer is outside
 *   of and that package (for a subpath, the nested root) has no `moduleName`;
 *   or when the importer is in a package and the target is a workspace-root
 *   (`@/`, `./`) path under no package
 *
 * @example Cross-package import
 * ```typescript
 * const normalized = toImportModule({
 *   destinationPath: './packages/client/src/api.ts',
 *   module: './packages/types/models/User.ts',
 *   packages: [
 *     { rootPath: './packages/types', moduleName: '@company/types' },
 *     { rootPath: './packages/client', moduleName: '@company/client' }
 *   ]
 * });
 * console.log(normalized); // '@company/types'
 * ```
 *
 * @example Intra-package import (same package)
 * ```typescript
 * const normalized = toImportModule({
 *   destinationPath: './packages/types/src/index.ts',
 *   module: './packages/types/models/User.ts',
 *   packages: [
 *     { rootPath: './packages/types', moduleName: '@company/types' }
 *   ]
 * });
 * console.log(normalized); // '@/models/User.ts' (truncates root path)
 * ```
 *
 * @example Subpath export (nested roots)
 * ```typescript
 * const packages = [
 *   { rootPath: './packages/sdk/src', moduleName: '@company/sdk' },
 *   { rootPath: './packages/sdk/src/models', moduleName: '@company/sdk/models' }
 * ];
 * toImportModule({
 *   destinationPath: './packages/sdk/src/client/getUser.ts',
 *   module: './packages/sdk/src/models/User.ts',
 *   packages
 * }); // '@/models/User.ts' — inside the package, one alias
 * toImportModule({
 *   destinationPath: './apps/api/src/routes/users.ts',
 *   module: './packages/sdk/src/models/User.ts',
 *   packages
 * }); // '@company/sdk/models' — outside it, the subpath
 * ```
 *
 * @example One subpath for each file
 * ```typescript
 * toImportModule({
 *   destinationPath: './apps/api/src/routes/users.ts',
 *   module: './packages/models/src/user.generated.ts',
 *   packages: [{ rootPath: './packages/models/src', moduleName: '@company/models/*' }]
 * }); // '@company/models/user.generated'
 * ```
 *
 * @example No package match (returns original path)
 * ```typescript
 * const normalized = toImportModule({
 *   destinationPath: './src/index.ts',
 *   module: './src/utils.ts',
 *   packages: []
 * });
 * console.log(normalized); // './src/utils.ts'
 * ```
 */
export const toImportModule = ({
  destinationPath,
  module,
  packages
}: ToImportModuleArgs): string => {
  // A module not spelled from the workspace root is a specifier (`zod`,
  // `@tanstack/query`, `types/y.ts`) and is written as it is; only an export
  // path is re-keyed through the package roots. The same predicate decides
  // in `register`, so a string is never a specifier there and a path here.
  if (!hasWorkspaceAnchor(module)) {
    return module
  }

  const match = matchPackage({ path: module, packages })

  if (!match) {
    const importer = matchPackage({ path: destinationPath, packages })

    if (importer) {
      throw new Error(
        `'${destinationPath}' is in package root '${importer.outermost.rootPath}' but imports ` +
          `'${module}', which is under no package root. A package file resolves '@/' from ` +
          `its own root, so add a package root containing '${module}' to settings.packages.`
      )
    }

    return module
  }

  if (isUnderRoot({ path: destinationPath, rootPath: match.outermost.rootPath })) {
    return toAliasPath({ path: module, rootPath: match.outermost.rootPath })
  }

  if (!match.innermost.moduleName) {
    throw new Error(toMissingModuleNameMessage({ match, destinationPath, module }))
  }

  const { moduleName, rootPath } = match.innermost

  if (!moduleName.endsWith(FILE_WILDCARD)) {
    return moduleName
  }

  const packageName = moduleName.slice(0, -FILE_WILDCARD.length)
  const file = toAliasPath({ path: module, rootPath }).slice('@/'.length)

  // The root folder itself: its barrel, which is the package's own entry.
  if (file === '') {
    return packageName
  }

  return `${packageName}/${file.replace(/\.[^./]+$/, '')}`
}

type ToMissingModuleNameMessageArgs = {
  match: PackageMatch
  destinationPath: WorkspacePath
  module: string
}

const toMissingModuleNameMessage = ({
  match: { outermost, innermost },
  destinationPath,
  module
}: ToMissingModuleNameMessageArgs): string => {
  const message =
    `Package root '${innermost.rootPath}' has no moduleName, but '${destinationPath}' imports ` +
    `'${module}' from outside it. Set moduleName on that root in settings.packages`

  if (outermost === innermost || !outermost.moduleName) {
    return `${message}.`
  }

  const subpath = innermost.rootPath.slice(outermost.rootPath.length + 1)

  return `${message} — a nested root is a subpath export and needs its own name, like '${outermost.moduleName}/${subpath}'.`
}

/** Arguments for {@link toFileImport}. */
export type ToFileImportArgs = {
  /** The file the import is written in. */
  destinationPath: string
  /** The imported file: an export path, in any spelling of a workspace path. */
  module: string
  /** The import as the default writes it: `@/…` from the package root. */
  alias: string
  imports: ImportSettings
}

/** The extensions of a TypeScript source file. Only an import that ends with one takes `extension`. */
const SOURCE_EXTENSION = /\.(?:ts|tsx|mts|cts)$/

/**
 * The path with `extension` in place of its TypeScript extension. An import
 * of a folder, of a file of another kind (`pets.json`) or of a name with a
 * dot and no extension (`api.client`) stays as it is: the setting names the
 * extension that the build gives a TypeScript file.
 */
const withExtension = (path: string, extension: string | undefined): string =>
  extension === undefined ? path : path.replace(SOURCE_EXTENSION, extension)

/** The folders and the file of a workspace path. A doubled slash is one slash. */
const toSegments = (path: string): string[] => toWorkspacePath(path).split('/').filter(Boolean)

/**
 * The import of a file of the same package, as `settings.imports` asks for
 * it ({@link ImportSettings}).
 *
 * A relative path is the same from the workspace root and from a package
 * root, because both files are under the one root. So it is made from the
 * two workspace paths, and needs no package.
 *
 * @example
 * ```typescript
 * toFileImport({
 *   destinationPath: '@/src/client/getUser.ts',
 *   module: '@/src/models/User.ts',
 *   alias: '@/src/models/User.ts',
 *   imports: { style: 'relative', extension: '.js' }
 * }) // '../models/User.js'
 * ```
 */
export const toFileImport = ({
  destinationPath,
  module,
  alias,
  imports
}: ToFileImportArgs): string => {
  if (imports.style !== 'relative') {
    return withExtension(alias, imports.extension)
  }

  const from = toSegments(destinationPath).slice(0, -1)
  const to = toSegments(module)
  const shared = from.findIndex((segment, index) => segment !== to[index])
  const depth = shared === -1 ? from.length : shared
  const up = from.slice(depth).map(() => '..')
  const path = [...(up.length > 0 ? up : ['.']), ...to.slice(depth)].join('/')

  return withExtension(path, imports.extension)
}

/** Arguments for {@link toRenderedModule}. */
export type ToRenderedModuleArgs = {
  /** The file the import is written in. */
  destinationPath: WorkspacePath
  /** The module as registered: an export path (`@/…`) or a module specifier. */
  module: string
  packages: ToImportModuleArgs['packages']
  /** How an import of a file of the same package is written. Not set: as `@/…`. */
  imports?: ImportSettings
}

/**
 * The module text an import in `destinationPath` renders: the module through
 * {@link toImportModule} when the settings declare packages, else as it was
 * registered. Header imports (`TsFile`) and dynamic imports
 * (`TsDynamicImport`) both render through this, so one module is never
 * written two ways.
 *
 * With `imports`, an import of a file of the same package is then written
 * by {@link toFileImport}. A module specifier (`zod`) and the `moduleName`
 * of another package stay as they are.
 */
export const toRenderedModule = ({
  destinationPath,
  module,
  packages,
  imports
}: ToRenderedModuleArgs): string => {
  const rendered = packages ? toImportModule({ destinationPath, module, packages }) : module

  if (!imports || !hasWorkspaceAnchor(module)) {
    return rendered
  }

  // A file of another package is imported by the name of that package, which
  // can itself start with `@/`. So the package decides, not the text.
  const target = matchPackage({ path: module, packages })

  if (target && !isUnderRoot({ path: destinationPath, rootPath: target.outermost.rootPath })) {
    return rendered
  }

  return toFileImport({ destinationPath, module, alias: rendered, imports })
}
