import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import { toJsonContent } from '@/oas/mediaType/jsonMediaType.ts'

/**
 * The schema a `toSchema(mediaType?)` lookup returns: an exact key lookup when
 * `mediaType` is given, else the schema of `toJsonContent`. `nothing` when
 * there is no such media type or it has no schema.
 */
export const toContentSchema = (
  content: Record<string, OasMediaType> | undefined,
  mediaType: string | undefined
): Maybe<OasRef<'schema'>> =>
  mediaType === undefined
    ? toJsonContent(content).map(({ schema }) => schema)
    : (content?.[mediaType]?.schema ?? nothing)
