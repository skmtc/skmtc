import { basename } from '@std/path/posix/basename'
import { dirname } from '@std/path/posix/dirname'

/** The name of the file that declares the modules of its folder. */
export const MODULE_FILE = 'mod.rs'

/**
 * The module that a file is, from its path: the name of the file up to
 * its first dot. `@/models/order.rs` and `@/models/order.generated.rs`
 * are both the module `order`.
 *
 * Make the name of the file with
 * {@link import('@/src/RsName.ts').RsName.toModuleName}, which gives a
 * name that Rust reads as a module.
 */
export const toModuleName = (path: string): string => basename(path).split('.')[0]

/**
 * The file that declares the module of the file at `path`: the `mod.rs`
 * of the same folder.
 */
export const toModuleFilePath = (path: string): string => `${dirname(path)}/${MODULE_FILE}`
