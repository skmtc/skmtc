import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import { List } from '@skmtc/core/List'
import { dirname } from '@std/path/posix/dirname'
import { relative } from '@std/path/posix/relative'
import { isModuleFile, toModuleName } from '@/src/toModuleName.ts'

/** Constructor arguments for {@link RsModulePath}. */
export type RsModulePathArgs = {
  /** The export path of the file that writes the path: `@/operations.rs`. */
  from: string
  /** The export path of the file that is the module: `@/types/pet.rs`. */
  to: string
}

/**
 * The path of a module of the project, as another file of the project
 * writes it: `super::pet`, `super::types::pet`.
 *
 * A file is a module, and the `mod.rs` of a folder is the module of the
 * folder. So the path from one generated file to another is relative: it
 * goes up with `super` to the folder that holds both, and then down
 * through the folders to the module. It never names the root of the
 * crate, which the engine does not know.
 *
 * | From | To | Path |
 * |---|---|---|
 * | `@/types/order.rs` | `@/types/pet.rs` | `super::pet` |
 * | `@/operations.rs` | `@/types/pet.rs` | `super::types::pet` |
 * | `@/types/pet.rs` | `@/client.rs` | `super::super::client` |
 * | `@/operations.rs` | `@/mod.rs` | `super` |
 */
export class RsModulePath {
  /** The folders between the two files: `..` for a step up, and a name for a step down. */
  steps: string[]
  /** The name of the module, or `nothing` for the `mod.rs` of a folder. */
  module: Maybe<string>
  segments: List

  constructor({ from, to }: RsModulePathArgs) {
    this.steps = relative(dirname(from), dirname(to)).split('/')
    this.module = isModuleFile(to) ? nothing : new Present(toModuleName(to))

    this.segments = new List([
      'super',
      ...this.steps.filter(step => step !== '').map(step => (step === '..' ? 'super' : step)),
      this.module
    ], '::')
  }

  toString(): string {
    return `${this.segments}`
  }
}
