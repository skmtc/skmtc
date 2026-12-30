import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasVoid } from '@/oas/void/Void.ts'
import type { InsertSchemaArgs } from '@/context/generateTypes.ts'
import type {
  AnyInsertArgs,
  InsertModelArgs,
  InsertOasOperationArgs,
  InsertParamsArgs,
  InsertWebhookArgs
} from '@/context/generateTypes.ts'
import type { DefinitionBase } from '@/dsl/Definition.ts'
import { type FindDefinitionsQuery, matchDefinitions } from '@/dsl/CodeFileBase.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { Index } from '@/dsl/Index.ts'
import type { Inserted } from '@/dsl/Inserted.ts'
import type { LangSnippetConstructor } from '@/dsl/Lang.ts'
import {
  type ParamsExportPathConfigArgs,
  type ParamsProjectionBaseConfig,
  type ParamsProjectionConstructorArgs,
  type ParamsProjectionInstance,
  type ParamsProjectionStatics,
  toParamsProjectionBase
} from '@/dsl/toParamsProjectionBase.ts'

/** What an Index's `toExportPath` gets: the params, the name of the Index, and the function that makes its path. */
export type ToIndexExportPathArgs<Params = undefined> = ParamsExportPathConfigArgs<Params>

/**
 * Configuration for {@link toIndexBase}: that of a projection with params.
 *
 * An Index has no subject. Its name, its kind and its file come from its
 * params, so two inserts with the same params give the same Index.
 */
export type IndexBaseConfig<
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
> = ParamsProjectionBaseConfig<Params, IdType> & {
  /**
   * Whether the file of the Index imports each member that has a file of
   * its own. Default: `true`. Set `false` when the code of the Index reaches
   * its members another way, such as an `import()` at run time: the Index
   * still holds each member, and writes what it needs of it in `toString()`.
   */
  importsMembers?: boolean
}

/** The arguments that the constructor of an Index gets. */
export type IndexConstructorArgs<Params = undefined> = ParamsProjectionConstructorArgs<Params>

/**
 * What an Index gets from its base class, on `this`.
 *
 * `Member` is the kind of value that the Index holds. `Params` is what
 * says which Index it is, for a class with more than one.
 */
export interface IndexInstance<Member extends GeneratedValue = GeneratedValue, Params = undefined>
  extends ParamsProjectionInstance<Params>, Index {
  /** The definitions inserted into the Index, in the order they came. */
  definitions: DefinitionBase<Member>[]
  /**
   * Adds a definition. A definition that is added again with the same
   * generator key changes nothing. Another definition with the same
   * declaration key throws.
   */
  addDefinition(definition: DefinitionBase<Member>): void
  /** The definitions that match, or `undefined` when none does. With no query, every definition. */
  findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined
  /**
   * Inserts a projection of any kind into this Index, as `context.insert`
   * inserts one into a file. What says which definition it is goes beside
   * the projection: `params`, `operation`, `ref` or `webhook`.
   *
   * A projection with a file of its own is written there. This Index holds
   * it, and the file of this Index imports it. A projection with no file is
   * written only here.
   */
  insert: IndexInsert<Member>
}

/** `insert` of an Index: {@link import('@/context/generateTypes.ts').Insert}, for the members of the Index. */
export type IndexInsert<Member extends GeneratedValue> = {
  <V extends ParamsProjectionInstance<InnerParams> & GeneratedValue, InnerParams = undefined>(
    args: InsertParamsArgs<V, InnerParams> & MemberProjection<Member>
  ): Inserted<V, undefined>
  <V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
  <V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
    args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
  ): Inserted<V, EnrichmentType>
}

/** A class that builds a value that the Index holds. */
export type MemberProjection<Member extends GeneratedValue> = {
  projection: { prototype: Member }
}

/** The class that {@link toIndexBase} returns. */
export interface IndexBaseClass<
  Member extends GeneratedValue,
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
> extends ParamsProjectionStatics<Params, IdType> {
  new (args: IndexConstructorArgs<Params>): IndexInstance<Member, Params>
  prototype: IndexInstance<Member, Params>
}

/**
 * Builds the base class of an Index: a definition that holds other
 * definitions, each under its identifier.
 *
 * An Index is a projection with params that is also a collection. It does
 * not say which kinds of definition it holds, and it is not for one kind
 * of subject. A class that extends it says how the definitions are
 * written, in `toString()`.
 */
export const toIndexBase = <
  Member extends GeneratedValue,
  Params = undefined,
  IdType extends IdentifierType = IdentifierType
>(
  base: LangSnippetConstructor,
  config: IndexBaseConfig<Params, IdType>
): IndexBaseClass<Member, Params, IdType> => {
  return class extends toParamsProjectionBase(base, config) {
    definitions: DefinitionBase<Member>[] = []
    importsMembers: boolean = config.importsMembers ?? true

    addDefinition(definition: DefinitionBase<Member>): void {
      const { identifier, generatorKey } = definition
      const key = identifier.declarationKey()
      const existing = this.definitions.find(member => member.identifier.declarationKey() === key)

      if (existing === undefined) {
        this.definitions.push(definition)
        return
      }

      if (existing.generatorKey !== generatorKey) {
        throw new Error(
          `Index rule: '${identifier.name}' in '${this.settings.identifier.name}' — already added with key '${existing.generatorKey}', not '${generatorKey}'.`
        )
      }
    }

    findDefinitions(query?: FindDefinitionsQuery): DefinitionBase[] | undefined {
      return matchDefinitions(this.definitions, query, () => undefined)
    }

    insert<V extends ParamsProjectionInstance<InnerParams> & GeneratedValue, InnerParams = undefined>(
      args: InsertParamsArgs<V, InnerParams> & MemberProjection<Member>
    ): Inserted<V, undefined>
    insert<V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
      args: InsertOasOperationArgs<V, EnrichmentType, ProjectionOptions>
    ): Inserted<V, EnrichmentType>
    insert<V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
      args: InsertModelArgs<V, EnrichmentType, ProjectionOptions>
    ): Inserted<V, EnrichmentType>
    insert<V extends Member, EnrichmentType = undefined, ProjectionOptions = undefined>(
      args: InsertWebhookArgs<V, EnrichmentType, ProjectionOptions>
    ): Inserted<V, EnrichmentType>
    // Each kind goes to the form of `context.insert` for it, with this Index.
    insert(args: Exclude<AnyInsertArgs, InsertSchemaArgs<OasSchema | OasVoid, GeneratedValue, unknown, unknown>>): unknown {
      if ('operation' in args) {
        return this.context.insert({ ...args, index: this })
      }

      if ('ref' in args) {
        return this.context.insert({ ...args, index: this })
      }

      if ('webhook' in args) {
        return this.context.insert({ ...args, index: this })
      }

      return this.context.insert({ ...args, index: this })
    }
  }
}
