import { parseModuleName } from '@skmtc/core/parseModuleName'
import { isRootPackage } from '@/lib/root-imports.ts'
import { toCorePin } from '@/lib/stack-core.ts'

const CORE_NAME = '@skmtc/core'

/** The rule of `toGeneratorIds` in `root-deno-json.ts`, for one import name. */
export const isGeneratorName = (name: string): boolean => parseModuleName(name).packageName.startsWith('gen-')

/**
 * The core pin for a clone's record. A published generator pins one core
 * version. As an exact range, each later clone on another patch would stop on
 * a clone that stays, and `--force` on that one deletes its edits. Before
 * version 1 a minor is the breaking step, so the record has the caret range:
 * that patch or a later one of the same minor.
 */
const toCoreMinorPin = (pin: string): string => {
  const corePin = toCorePin(pin)
  return corePin.type === 'exact' ? `jsr:${CORE_NAME}@^${corePin.version}` : pin
}

type ClonePinsArgs = {
  /** Every pin of the published version, by import name. */
  imports: Record<string, string>
  /**
   * Whether a specifier in the source names the import. JSR serves a
   * `deno.json` that also pins what only the tests import, and no test file.
   */
  isReferenced: (name: string) => boolean
}

/**
 * Where each pin of a cloned generator goes. This is the one place that
 * decides it; `planRootImports` then chooses the versions of {@link root}.
 */
export class ClonePins {
  /**
   * For the project's root `deno.json`: a package that the source imports,
   * under the name of the package (`isRootPackage`). Not a generator: a
   * generator is in the stack only when the command adds it.
   */
  root: Record<string, string>
  /**
   * For the clone's own `imports`, when the root does not have the name:
   * every other pin. A generator, a path, a URL, a pin with a subpath, an
   * alias, the core, and a pin that no specifier names (it can be in use with
   * none, as the package of `compilerOptions.jsxImportSource` is).
   */
  own: Record<string, string>
  /**
   * For the clone's record (`clone-record.ts`): what went to the root, and
   * the core. The root has both, so the clone's own `imports` has neither.
   */
  record: Record<string, string>

  constructor({ imports, isReferenced }: ClonePinsArgs) {
    const isForRoot = ([name, pin]: [string, string]) =>
      !isGeneratorName(name) && isRootPackage(name, pin) && isReferenced(name)
    const pins = Object.entries(imports)
    const core = imports[CORE_NAME]

    this.root = Object.fromEntries(pins.filter(isForRoot))
    this.own = Object.fromEntries(pins.filter(pin => !isForRoot(pin)))
    this.record = core === undefined ? this.root : { [CORE_NAME]: toCoreMinorPin(core), ...this.root }
  }
}
