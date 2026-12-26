import { OasComponents } from '@/oas/components/Components.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import type { RefFields } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'
import type { RefName } from '@/types/RefName.ts'
import { fillers } from '@/testing/mod.ts'

type ToRef = (name: string, siblings?: Partial<RefFields<'schema'>>) => OasRef<'schema'>

type SchemaRefs<Schemas> = {
  schemas: Schemas
  ref: ToRef
  document: OasDocument
}

/**
 * Component schemas made by name, and refs that resolve to them. A test
 * that needs an object, a union or an intersection below another schema
 * makes it a component here, as the parser does, and puts `ref(name)` at the
 * position.
 */
export const toSchemaRefs = <Schemas extends Record<string, OasSchema | OasRef<'schema'>>>(
  make: (ref: ToRef) => Schemas
): SchemaRefs<Schemas> => {
  const document = new OasDocument()
  const context = toRefParseContextStub({ type: 'oas', value: document })
  const ref: ToRef = (name, siblings = {}) =>
    new OasRef({ ...siblings, refType: 'schema', $ref: `#/components/schemas/${name}` }, context)
  const schemas = make(ref)

  document.fields = {
    openapi: '3.0.3',
    info: new OasInfo({ ...fillers.OasInfo, title: 't', version: '1' }),
    operations: [],
    components: new OasComponents({
      schemas: Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name as RefName, schema]))
    })
  }

  return { schemas, ref, document }
}
