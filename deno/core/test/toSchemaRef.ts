import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'

/**
 * A ref to `schema`, as a component of a document of its own. For a test
 * that builds a media type by hand: the schema of a media type is a ref.
 */
export const toSchemaRef = (schema: OasSchema): OasRef<'schema'> => toSchemaRefs(() => ({ Schema: schema })).ref('Schema')
