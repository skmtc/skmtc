import { basename } from '@std/path/posix/basename'
import { dirname } from '@std/path/posix/dirname'

/** The name of the file that declares the modules of its folder. */
export const MODULE_FILE = 'mod.rs'

/** Whether the file at `path` is the `mod.rs` of its folder: the module that the folder is. */
export const isModuleFile = (path: string): boolean => basename(path) === MODULE_FILE

/**
 * The module that a file is, from its path: the name of the file up to
 * its first dot. `@/types/order.rs` and `@/types/order.generated.rs`
 * are both the module `order`. The `mod.rs` of a folder is the module of
 * the folder: `@/types/mod.rs` is the module `types`.
 *
 * Make the name of the file with
 * {@link import('@/src/RsName.ts').RsName.toModuleName}, which gives a
 * name that Rust reads as a module.
 */
export const toModuleName = (path: string): string =>
  isModuleFile(path) ? basename(dirname(path)) : basename(path).split('.')[0]

/**
 * The file that declares the module of the file at `path`: the `mod.rs`
 * of the same folder. For the `mod.rs` of a folder, it is the `mod.rs` of
 * the folder above.
 */
export const toModuleFilePath = (path: string): string =>
  `${dirname(isModuleFile(path) ? dirname(path) : path)}/${MODULE_FILE}`

/**
 * Whether the file at `path` is the `mod.rs` at the root of the generated
 * files (`@/mod.rs`). No generated file declares it: the project does,
 * with one `mod` line.
 */
export const isRootModuleFile = (path: string): boolean =>
  isModuleFile(path) && dirname(dirname(path)) === '.'
