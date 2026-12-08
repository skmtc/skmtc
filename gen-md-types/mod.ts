export { mdTypesEntry, mdTypesEntry as default, mdTypesProjections } from './src/mod.ts'

// The projections: a type's section in a document, and an expandable object's page.
export { TypeDefinition } from './src/snippets/TypeDefinition.ts'
export { ObjectPage } from './src/snippets/ObjectPage.ts'

// The Markdown language, for a generator that writes Markdown files.
export { MdSnippet } from './src/lang/MdSnippet.ts'
export { toMdOasOperationIndexBase } from './src/lang/toMdOasOperationIndexBase.ts'

// A schema's rows, and the same rows in a document, with each type they link to.
export { Schema } from './src/snippets/Schema.ts'
export { DocumentSchema } from './src/snippets/DocumentSchema.ts'

// The parts of a Markdown document that a schema's rows are made of.
export { Description, DescriptionClause } from './src/snippets/Description.ts'
export { ExternalDocs, type ExternalDocsData } from './src/snippets/ExternalDocs.ts'
export { Heading } from './src/snippets/Heading.ts'
export { InlineCode } from './src/snippets/InlineCode.ts'
export { Name } from './src/snippets/Name.ts'
export { UnresolvedMarker } from './src/snippets/Unresolved.ts'
export { YamlField, YamlString } from './src/snippets/Yaml.ts'

// A `$ref` that can name nothing, resolved without a throw.
export { safeResolve, toSiteSchema, type SiteSchema } from './src/safeResolve.ts'
