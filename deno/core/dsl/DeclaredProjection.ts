import type { ToModelExportPathArgs } from '@/dsl/model/types.ts'
import type { ToOasOperationExportPathArgs } from '@/dsl/operation/oas/types.ts'
import type { ToWebhookExportPathArgs } from '@/dsl/webhook/types.ts'
import type { WorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'

/**
 * A model projection class as a generator's entry declares it: the statics
 * core can read before it constructs anything.
 *
 * The statics are methods, not function properties. TypeScript compares a
 * method's parameters both ways, so projection classes with different
 * enrichment and option types fit in one list.
 */
export type DeclaredModelProjection = {
  id: string
  type: 'model'
  toExportPath(args: ToModelExportPathArgs<unknown, unknown>): WorkspacePath
}

/** An OpenAPI operation projection class as an entry declares it. See {@link DeclaredModelProjection}. */
export type DeclaredOasOperationProjection = {
  id: string
  type: 'oasOperation'
  toExportPath(args: ToOasOperationExportPathArgs<unknown, unknown>): WorkspacePath
  /** `false` for a projection with no file of its own: it is written only in an Index. */
  hasFile?: boolean
}

/** A webhook projection class as an entry declares it. See {@link DeclaredModelProjection}. */
export type DeclaredWebhookProjection = {
  id: string
  type: 'webhook'
  toExportPath(args: ToWebhookExportPathArgs<unknown, unknown>): WorkspacePath
}

/**
 * A projection class in an entry's `projections` list.
 *
 * An entry lists every projection class its generator can insert: its own,
 * and each one of another generator that it inserts, such as the model
 * projection an operation generator takes its schemas from. From the list,
 * core can know before a run which files the generator can write.
 *
 * Projections with the same `type` and `id`, and the same `toExportPath`
 * function (compared by reference), are taken to give the same answers: the
 * file plan asks one of them for all. So the answer of that static must not
 * depend on the class it is called on, through `this`. Their enrichments are
 * the same, because core reads them by the generator's id and the subject.
 *
 * The static of a projection base reads `this` for one thing: the name of
 * the definition, when the config builds its path from `name`. Classes that
 * share the static get the same name from the run, because the run claims a
 * name by the generator key, which they share. A class that overrides
 * `toIdentifierName` must override `toExportPath` too.
 */
export type DeclaredProjection =
  | DeclaredModelProjection
  | DeclaredOasOperationProjection
  | DeclaredWebhookProjection
