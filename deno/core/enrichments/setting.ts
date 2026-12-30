import * as v from 'valibot'
import { Maybe } from '@/dsl/Nothing.ts'

/** The default of a {@link SettingSchema}: a function, so that `v.object` runs the schema of a key that is absent. */
type NoValue = () => undefined

/** The schema that {@link setting} makes: `v.optional(schema)`, with the parsed value in a `Maybe`. */
export type SettingSchema<Schema extends v.GenericSchema> = v.SchemaWithPipe<
  readonly [
    v.OptionalSchema<Schema, NoValue>,
    v.TransformAction<v.InferOutput<Schema> | undefined, Maybe<v.InferOutput<Schema>>>
  ]
>

const noValue: NoValue = () => undefined

/**
 * An optional setting of a generator: a key that `skmtc.config.json` can leave
 * out, and a `Maybe` in the generator. Use it in place of `v.optional(schema)`
 * in an enrichment schema. A setting with a default value stays
 * `v.optional(schema, value)`: it is never absent.
 *
 * `v.object` leaves out an absent `v.optional` key and does not run its
 * schema, so a transform alone would give `undefined`. It does run a schema
 * that has a default, and the default here is a function that gives no value.
 *
 * @example
 * ```ts
 * import { setting } from '@skmtc/core/setting'
 * import * as v from 'valibot'
 *
 * const subjectSchema = setting(v.object({ name: setting(v.string()) }))
 *
 * const { subject } = v.parse(v.object({ subject: subjectSchema }), {})
 * const name = subject.map(({ name }) => name).valueOr('pet')
 * ```
 */
export const setting = <Schema extends v.GenericSchema>(schema: Schema): SettingSchema<Schema> =>
  v.pipe(
    v.optional(schema, noValue),
    v.transform((value: v.InferOutput<Schema> | undefined): Maybe<v.InferOutput<Schema>> => Maybe.fromUndefined(value))
  )
