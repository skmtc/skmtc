import type { Generator } from '@/lib/generator.ts'
import { camelCase } from '@skmtc/core/strings'
import { join } from '@std/path/join'

export class ModelGenerator {
  generator: Generator

  constructor(generator: Generator) {
    this.generator = generator
  }

  async createModelFiles(generatorPath: string) {
    const srcPath = join(generatorPath, 'src')

    const mainModule = camelCase(this.generator.packageName, { upperFirst: true })

    await Deno.mkdir(srcPath, { recursive: true })

    const modContent = this.toModelMod(mainModule)
    await Deno.writeTextFile(join(srcPath, 'mod.ts'), modContent)

    const baseContent = this.toModelProjectionBase(mainModule)
    await Deno.writeTextFile(join(srcPath, 'base.ts'), baseContent)

    const projectionContent = this.toModelProjection(mainModule)
    await Deno.writeTextFile(join(srcPath, `${mainModule}Projection.ts`), projectionContent)
  }

  toModelMod(mainModule: string) {
    return `import { emptyEnrichmentSchema, toModelEntry } from '@skmtc/core'
import { ${mainModule}Projection } from './${mainModule}Projection.ts'

export const ${camelCase(this.generator.packageName)}Entry = toModelEntry({
  id: '${this.generator.toModuleName()}',

  toEnrichmentSchema: () => emptyEnrichmentSchema,

  transform({ context, ref }) {
    context.insert({ projection: ${mainModule}Projection, ref })
  }
})`
  }

  toModelProjectionBase(mainModule: string) {
    return `import { decapitalize, camelCase, toModelName } from '@skmtc/core'
import type { EmptyEnrichments, WorkspacePath } from '@skmtc/core'
import { toTsModelProjectionBase } from '@skmtc/lang-typescript'
import type { TsIdentifierType } from '@skmtc/lang-typescript'

// The type argument is the type of the entry's enrichment schema
// (src/mod.ts). The entry states the schema; the base states its type.
export const ${mainModule}Base = toTsModelProjectionBase<EmptyEnrichments>({
  id: '${this.generator.toModuleName()}',

  // \`ref.refName\` repeats across positions (\`…/properties/disk\` under two
  // schemas), so a ref into the document's content is named by its whole
  // pointer. A component is named by its \`refName\`.
  toIdentifierName({ ref }): string {
    return decapitalize(toModelName(ref, name => camelCase(name)))
  },

  toIdentifierType(): TsIdentifierType {
    return { type: 'variable' }
  },

  toExportPath({ ref, enrichments, variant, toWorkspacePath }): WorkspacePath {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    // toWorkspacePath adds the generated-file suffix (settings.generatedSuffix,
    // default '.generated').
    return toWorkspacePath(\`@/types/\${decapitalize(name)}.tsx\`)
  }
})
`
  }

  toModelProjection(mainModule: string) {
    return `import type { TypeSystemValue, GenerateContextType, RefParts, ContentSettings, EmptyEnrichments, WorkspacePath } from '@skmtc/core'
import { to${mainModule}Value } from './${mainModule}.ts'
import { ${mainModule}Base } from './base.ts'

type ConstructorArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  ref: RefParts
  // Matches the base's type argument.
  settings: ContentSettings<EmptyEnrichments>
}

export class ${mainModule}Projection extends ${mainModule}Base {
  value: TypeSystemValue
  constructor({ context, ref, settings, destinationPath }: ConstructorArgs) {
    super({ context, ref, settings })

    const schema = context.resolveSchemaRefOnce(ref)

    this.value = to${mainModule}Value({
      schema,
      required: true,
      destinationPath,
      context
    })
  }

  override toString() {
    return \`\${this.value}\`
  }
}`
  }
}
