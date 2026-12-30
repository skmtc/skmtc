import { camelCase, capitalize, isReferencedBack, Present } from '@skmtc/core'
import type {
  ContentSettings,
  GenerateContextType,
  RefParts,
  TypeSystemValue,
  WorkspacePath,
} from '@skmtc/core'
import { createVariable } from '@skmtc/lang-typescript'
import { toMyLibValue } from './MyLib.ts'
import { MyLibBase } from './base.ts'
import type { EnrichmentSchema } from './enrichments.ts'

type ConstructorArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  ref: RefParts
  settings: ContentSettings<EnrichmentSchema>
}

export class MyLibProjection extends MyLibBase {
  value: TypeSystemValue

  constructor(
    { context, ref, settings, destinationPath }: ConstructorArgs,
  ) {
    super({ context, ref, settings })

    const schema = context.resolveSchemaRefOnce(ref)

    this.value = toMyLibValue({
      schema,
      required: true,
      destinationPath,
      context,
    })

    // A recursive schema renders a lazy back-reference (see MyLibRef).
    // The enclosing `export const` then references its own initializer,
    // which TypeScript cannot type by inference — TS7022/TS7024.
    // `isReferencedBack` asks the model's pending entry, which counts each
    // reference back to it while this constructor runs, on its own or in a
    // cycle of several models. (Rendering here instead would orphan every
    // inner snippet from the attribution map.)
    if (isReferencedBack({ context, settings })) {
      // SLOT(recursion-annotation): a type expression that breaks the
      // cycle, valid in the emitted file (zod: `z.ZodType<Order>`, with
      // the type supplied by a peer type generator).
      this.settings.identifier.typeName = new Present(
        `MyLibSchema<${capitalize(camelCase(ref.refName))}>`,
      )
    }
  }

  // With these two statics a PEER generator can insert a schema that it
  // builds: `insert({ projection: MyLibProjection, schema, name })`. Keep them.
  static schemaToValueFn = (...args: Parameters<typeof toMyLibValue>) => {
    return toMyLibValue(...args)
  }

  static createIdentifier = createVariable

  override toString(): string {
    return `${this.value}`
  }
}
