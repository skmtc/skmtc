import type { GenerateContextType, GeneratorKey, StackTrail } from '@skmtc/core'
import { TsSnippet } from './TsSnippet.ts'
import { Group } from '@skmtc/core/Group'
import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** A heritage symbol — its name and the path it is exported from. */
export type TsHeritageSymbol = {
  name: string
  /** The path `name` is exported from (the import source — `toImportModule`'s
   *  `module`). **Required** — a heritage symbol always declares where it
   *  lives; whether it actually needs importing is decided centrally during
   *  registration (`register` drops a symbol whose source is the class's own
   *  file — it is already in scope). */
  exportPath: string
}

/**
 * Constructor arguments for {@link TsHeritage}.
 */
export type TsHeritageArgs = {
  context: GenerateContextType
  /** The file the class is rendered into — where the heritage imports register
   *  (`toImportModule`'s `destinationPath`). Required: it is always known
   *  (the class's own path), and the imports can't land without it. */
  destinationPath: WorkspacePath
  /** The superclass — rendered as `extends <name>`, or `nothing`. */
  extends: Maybe<TsHeritageSymbol>
  /** The interfaces — rendered as `implements <A>, <B>`. */
  implements?: TsHeritageSymbol[]
  /** Optional attribution (gen-maps) inputs. */
  generatorKey?: GeneratorKey
  stackTrail?: StackTrail
}

/**
 * A class's full heritage — the `extends` clause followed by the `implements`
 * clause — owning both its rendering and the imports of the symbols it names.
 * A {@link TsSnippet} (a *leaf* entity): it registers the superclass as a
 * **value** import and each interface as a **type-only** import into
 * `destinationPath` (the class's file). It registers unconditionally — the
 * same-file case (a symbol whose `exportPath` is `destinationPath`, already in
 * scope) is dropped centrally by `register`, so this entity needs no such check.
 * {@link TsClass} holds one of these and renders it straight onto the `{`; the
 * trailing space is built in.
 */
export class TsHeritage extends TsSnippet {
  /** `extends <name> `. */
  extendsClause: Maybe<Group<string>>
  /** `implements <A>, <B> `. */
  implementsClause: Maybe<Group<string>>

  constructor(args: TsHeritageArgs) {
    super({ context: args.context, generatorKey: args.generatorKey, stackTrail: args.stackTrail })

    const { destinationPath } = args

    const superclass = args.extends
    const interfaces = args.implements ?? []

    this.extendsClause = Group.from(new List<string>([superclass.map(({ name }) => name)]), 'extends ', ' ')
    this.implementsClause = Group.from(new List(interfaces.map(({ name }) => name)), 'implements ', ' ')

    // Register each heritage symbol — the superclass as a value import, each
    // interface as type-only. `register` drops any whose source is this same
    // file (already in scope), so no same-file check here. One register per
    // symbol; `TsFile.addImports` merges any that share a module.
    superclass.map(({ name, exportPath }) =>
      this.register({ imports: { [exportPath]: [name] }, destinationPath })
    )

    for (const { name, exportPath } of interfaces) {
      this.register({ imports: { [exportPath]: [{ name, type: 'type' }] }, destinationPath })
    }
  }

  override toString(): string {
    return `${this.extendsClause}${this.implementsClause}`
  }
}
