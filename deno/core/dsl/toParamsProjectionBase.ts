import type { GenerateContextType } from '@/context/generateTypes.ts'
import type { ContentSettings } from '@/dsl/ContentSettings.ts'
import { type GeneratorKey, toIndexGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { Lang, LangSnippetConstructor } from '@/dsl/Lang.ts'
import type { SnippetBase } from '@/dsl/SnippetBase.ts'
import { withDefinitionName } from '@/dsl/withDefinitionName.ts'
import type { ToWorkspacePath, WorkspacePath } from '@/types/WorkspacePath.ts'

/** What `toIdentifierName` and `toIdentifierType` get: the params that say which definition it is. */
export type ToParamsIdentifierArgs<Params = undefined> = {
  params: Params
}

/** What the static `toExportPath` gets: the params, and the function that makes its path. */
export type ToParamsExportPathArgs<Params = undefined> = {
  params: Params
  toWorkspacePath: ToWorkspacePath
  /**
   * The name of the definition. The engine gives the name it chose, which
   * can have a counter (`settings.generate.deduplicate`). A caller of the
   * static can leave it out: the path is then that of `toIdentifierName`.
   */
  name?: string
}

/**
 * What a config's `toExportPath` gets: the arguments of the static, and
 * always the name of the definition. A path that is built from `name` is
 * the path of the name with its counter.
 */
export type ParamsExportPathConfigArgs<Params = undefined> =
  & ToParamsExportPathArgs<Params>
  & { readonly name: string }

/** What `toGeneratorKey` gets: the settings of the definition. */
export type ToParamsGeneratorKeyArgs = {
  settings: ContentSettings
}

/**
 * Configuration for {@link toParamsProjectionBase}.
 *
 * The projection has no subject. Its name, its kind and its file come from
 * its params, so two inserts with the same params give the same definition.
 */
export type ParamsProjectionBaseConfig<
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
> = {
  id: string
  toIdentifierName: (args: ToParamsIdentifierArgs<Params>) => string
  toIdentifierType: (args: ToParamsIdentifierArgs<Params>, context: GenerateContextType) => IdType
  /**
   * The file of the definition. Leave it out for a projection with no file
   * of its own: it is inserted into an Index, and is written only there.
   *
   * `name` is the name the run gave the definition, which can have a counter:
   * build the path from `name` where the file must have the name of the
   * declaration.
   */
  toExportPath?: (args: ParamsExportPathConfigArgs<Params>) => WorkspacePath
}

/** The arguments that the constructor of a projection with params gets. */
export type ParamsProjectionConstructorArgs<Params = undefined> = {
  context: GenerateContextType
  params: Params
  settings: ContentSettings
}

/** What a projection with params gets from its base class, on `this`. */
export interface ParamsProjectionInstance<Params = undefined> extends SnippetBase {
  /** The identifier and the export path of the definition. */
  settings: ContentSettings
  /** The params that the projection was inserted with. */
  params: Params
}

/** The statics of a projection with params. */
export interface ParamsProjectionStatics<
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
> {
  lang: Lang
  id: string
  type: 'params'
  toIdentifierName: (args: ToParamsIdentifierArgs<Params>) => string
  toIdentifierType: (args: ToParamsIdentifierArgs<Params>, context: GenerateContextType) => IdType
  toExportPath: (args: ToParamsExportPathArgs<Params>) => WorkspacePath
  /** `false` for a projection with no file of its own: it is written only in an Index. */
  hasFile?: boolean
  toGeneratorKey(args: ToParamsGeneratorKeyArgs): GeneratorKey
}

/** The class that {@link toParamsProjectionBase} returns. */
export interface ParamsProjectionBaseClass<
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
> extends ParamsProjectionStatics<Params, IdType> {
  new (args: ParamsProjectionConstructorArgs<Params>): ParamsProjectionInstance<Params>
  prototype: ParamsProjectionInstance<Params>
}

/** A class of a projection with params, as `context.insert` takes it. */
export type ParamsProjection<V extends ParamsProjectionInstance<Params> & GeneratedValue, Params = undefined> =
  & { prototype: V }
  & (new (args: ParamsProjectionConstructorArgs<Params>) => V)
  & ParamsProjectionStatics<Params>

/**
 * Builds the base class of a projection with no subject: one definition
 * that its params name, such as a class that is the same for each document.
 *
 * An Index is this base with a collection of definitions: see
 * {@link import('./toIndexBase.ts').toIndexBase}.
 */
export const toParamsProjectionBase = <
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
>(
  base: LangSnippetConstructor,
  config: ParamsProjectionBaseConfig<Params, IdType>
): ParamsProjectionBaseClass<Params, IdType> => {
  return class extends base {
    static id = config.id
    static type = 'params' as const

    static toIdentifierName = config.toIdentifierName.bind(config)
    static toIdentifierType = config.toIdentifierType.bind(config)
    static hasFile = config.toExportPath !== undefined

    /** A projection with no file of its own is asked for a path only by mistake. */
    static toExportPath(args: ToParamsExportPathArgs<Params>): WorkspacePath {
      if (config.toExportPath === undefined) {
        throw new Error('The projection has no file of its own. Insert it into an Index.')
      }

      return config.toExportPath(withDefinitionName(args, () => this.toIdentifierName(args)))
    }

    /** The key of the definition: the generator, the file and the name. */
    static toGeneratorKey({ settings }: ToParamsGeneratorKeyArgs): GeneratorKey {
      return toIndexGeneratorKey({
        generatorId: config.id,
        exportPath: settings.exportPath,
        path: [...(settings.indexPath ?? []), settings.identifier].map(identifier => identifier.name)
      })
    }

    settings: ContentSettings
    params: Params

    constructor(args: ParamsProjectionConstructorArgs<Params>) {
      super({
        context: args.context,
        generatorKey: new.target.toGeneratorKey({ settings: args.settings })
      })

      this.settings = args.settings
      this.params = args.params
    }
  }
}
