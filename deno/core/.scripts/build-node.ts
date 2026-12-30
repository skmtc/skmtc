import { build, emptyDir } from 'jsr:@deno/dnt@0.43.2'
import denoJson from '../deno.json' with { type: 'json' }

// dnt builds the npm `@skmtc/core` package into ../../packages/core. Each
// `entryPoints` item becomes a fine-grained npm SUBPATH export
// (`@skmtc/core/OasDocument`, `@skmtc/core/ParseContext`, …) — this is how
// browser/node consumers (e.g. skmtc-hub `apps/main` docs) import only the
// parse segment and let their bundler tree-shake the codegen engine away.
// Restored from git (deleted in e137ac7b) + `./OasWebhook` added for the 3.1
// webhook IR; `./PrettierConfig` dropped (file removed); `./OasComponents`
// de-duplicated.
await emptyDir('../../packages/core')

/** One entry of package.json `exports`, as dnt writes it for an ES module build. */
type ExportEntry = { import?: string; default?: string }

const isExportEntry = (value: unknown): value is ExportEntry =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Gives every export a `default` condition, the same file as `import`. dnt
 * writes only `import` for an ES module build, so a `require` of a subpath
 * fails with ERR_PACKAGE_PATH_NOT_EXPORTED. Tools that load ES modules
 * through `require` hit that: Docusaurus loads plugins with jiti, which
 * resolves the CommonJS way. Node 22.12+ can `require` an ES module, so the
 * `default` condition is enough.
 */
const withDefaultCondition = (path: string): void => {
  const packageJson = JSON.parse(Deno.readTextFileSync(path))
  const exports: unknown = packageJson.exports
  if (!isExportEntry(exports)) throw new Error(`${path} has no exports map`)
  const entries = Object.values(exports)
  if (entries.length === 0) throw new Error(`${path} has an empty exports map`)
  for (const entry of entries) {
    if (!isExportEntry(entry) || typeof entry.import !== 'string') {
      throw new Error(`${path}: an export has no import condition`)
    }
    entry.default = entry.import
  }
  Deno.writeTextFileSync(path, JSON.stringify(packageJson, null, 2) + '\n')
}

await build({
  entryPoints: [
    './mod.ts',
    { name: './Brand', path: './types/Brand.ts' },
    { name: './collateExamples', path: './helpers/collateExamples.ts' },
    { name: './CustomValue', path: './dsl/CustomValue.ts' },
    { name: './DanglingRefError', path: './oas/ref/DanglingRefError.ts' },
    { name: './DenoJson', path: './types/DenoJson.ts' },
    { name: './EnrichmentRequest', path: './types/EnrichmentRequest.ts' },
    { name: './Enrichments', path: './types/Enrichments.ts' },
    { name: './extractInlineSchemas', path: './extract/extractInlineSchemas.ts' },
    { name: './formatNumber', path: './helpers/formatNumber.ts' },
    { name: './GeneratorKeys', path: './dsl/GeneratorKeys.ts' },
    { name: './Group', path: './dsl/Group.ts' },
    { name: './isEmpty', path: './helpers/isEmpty.ts' },
    { name: './List', path: './dsl/List.ts' },
    { name: './Manifest', path: './types/Manifest.ts' },
    { name: './Method', path: './types/Method.ts' },
    { name: './ModuleExport', path: './types/ModuleExport.ts' },
    { name: './Nothing', path: './dsl/Nothing.ts' },
    { name: './OasArray', path: './oas/array/Array.ts' },
    { name: './OasBoolean', path: './oas/boolean/Boolean.ts' },
    { name: './OasComponents', path: './oas/components/Components.ts' },
    { name: './OasDiscriminator', path: './oas/discriminator/Discriminator.ts' },
    { name: './OasDocument', path: './oas/document/Document.ts' },
    { name: './OasInfo', path: './oas/info/Info.ts' },
    { name: './OasInteger', path: './oas/integer/Integer.ts' },
    { name: './OasNumber', path: './oas/number/Number.ts' },
    { name: './OasObject', path: './oas/object/Object.ts' },
    { name: './OasOperation', path: './oas/operation/Operation.ts' },
    { name: './OasParameter', path: './oas/parameter/Parameter.ts' },
    { name: './OasRef', path: './oas/ref/Ref.ts' },
    { name: './OasRefData', path: './oas/ref/ref-types.ts' },
    { name: './OasRequestBody', path: './oas/requestBody/RequestBody.ts' },
    { name: './OasResponse', path: './oas/response/Response.ts' },
    { name: './OasSchema', path: './oas/schema/Schema.ts' },
    { name: './OasServer', path: './oas/server/Server.ts' },
    { name: './OasString', path: './oas/string/String.ts' },
    { name: './OasTag', path: './oas/tag/Tag.ts' },
    { name: './OasUnknown', path: './oas/unknown/Unknown.ts' },
    { name: './OasVoid', path: './oas/void/Void.ts' },
    { name: './OasWebhook', path: './oas/webhook/Webhook.ts' },
    { name: './ParseContext', path: './context/ParseContext.ts' },
    { name: './Preview', path: './types/Preview.ts' },
    { name: './refFns', path: './helpers/refFns.ts' },
    { name: './RefName', path: './types/RefName.ts' },
    { name: './Results', path: './types/Results.ts' },
    { name: './Settings', path: './types/Settings.ts' },
    { name: './StackTrail', path: './context/StackTrail.ts' },
    { name: './Stringable', path: './dsl/Stringable.ts' },
    { name: './strings', path: './helpers/strings.ts' },
    { name: './toResolvedArtifactPath', path: './helpers/toResolvedArtifactPath.ts' },
    { name: './normalizeWorkspacePath', path: './helpers/normalizeWorkspacePath.ts' },
    { name: './toWorkspacePath', path: './helpers/toWorkspacePath.ts' },
    { name: './applyGeneratedSuffix', path: './helpers/applyGeneratedSuffix.ts' },
    { name: './ParseIssue', path: './context/ParseIssue.ts' },
    { name: './EnrichmentDefaults', path: './types/EnrichmentDefaults.ts' },
    { name: './EnrichmentWarning', path: './enrichments/EnrichmentWarning.ts' },
    { name: './EnrichmentJsonSchemas', path: './enrichments/toEnrichmentJsonSchemas.ts' },
    { name: './ConfigJsonSchema', path: './enrichments/toConfigJsonSchema.ts' },
    { name: './FormatterConfig', path: './types/FormatterConfig.ts' },
    { name: './SkmtcDocument', path: './types/SkmtcDocument.ts' },
    { name: './SupportedSubjects', path: './types/SupportedSubjects.ts' },
    { name: './toArtifacts', path: './run/toArtifacts.ts' },
    { name: './toModelEntry', path: './dsl/model/toModelEntry.ts' },
    { name: './toOasOperationEntry', path: './dsl/operation/oas/toOasOperationEntry.ts' },
    { name: './ModuleSelect', path: './types/ModuleSelect.ts' },
    { name: './OasSecurityScheme', path: './oas/securitySchemes/SecurityScheme.ts' },
    { name: './OasSecurityRequirement', path: './oas/securityRequirement/SecurityRequirement.ts' },
    { name: './jsonMediaType', path: './oas/mediaType/jsonMediaType.ts' },
    { name: './OasMediaType', path: './oas/mediaType/MediaType.ts' },
    { name: './OasLink', path: './oas/link/Link.ts' },
    { name: './OasHeader', path: './oas/header/Header.ts' },
    { name: './OasExample', path: './oas/example/Example.ts' },
    { name: './readEnrichments', path: './enrichments/readEnrichments.ts' },
    { name: './setting', path: './enrichments/setting.ts' },
    { name: './MarkdownFile', path: './dsl/MarkdownFile.ts' },
    { name: './Index', path: './dsl/Index.ts' },
    { name: './matchPackage', path: './helpers/matchPackage.ts' },
    { name: './OasParameterTypes', path: './oas/parameter/parameter-types.ts' },
    { name: './GeneratorType', path: './types/GeneratorType.ts' },
    { name: './toSchemasV3', path: './parse/v3-0/schema/toSchemasV3.ts' },
    { name: './OasUnion', path: './oas/union/Union.ts' },
    { name: './OasIntersection', path: './oas/intersection/Intersection.ts' },
    { name: './withVariant', path: './helpers/withVariant.ts' },
    { name: './naming', path: './helpers/naming.ts' },
    { name: './SnippetBase', path: './dsl/SnippetBase.ts' },
    { name: './ReExportBase', path: './dsl/ReExportBase.ts' },
    { name: './oasOperationTypes', path: './dsl/operation/oas/types.ts' },
    { name: './toOasOperationProjectionBase', path: './dsl/operation/oas/toOasOperationProjectionBase.ts' },
    { name: './toIndexBase', path: './dsl/toIndexBase.ts' },
    { name: './Documented', path: './dsl/Documented.ts' },
    { name: './toParamsProjectionBase', path: './dsl/toParamsProjectionBase.ts' },
    { name: './modelTypes', path: './dsl/model/types.ts' },
    { name: './toModelProjectionBase', path: './dsl/model/toModelProjectionBase.ts' },
    { name: './ModelDriver', path: './dsl/model/ModelDriver.ts' },
    { name: './Lang', path: './dsl/Lang.ts' },
    { name: './ImportBase', path: './dsl/ImportBase.ts' },
    { name: './IdentifierType', path: './dsl/IdentifierType.ts' },
    { name: './IdentifierBase', path: './dsl/IdentifierBase.ts' },
    { name: './GeneratedValue', path: './dsl/GeneratedValue.ts' },
    { name: './FileIndex', path: './dsl/FileIndex.ts' },
    { name: './Definition', path: './dsl/Definition.ts' },
    { name: './DeclaredProjection', path: './dsl/DeclaredProjection.ts' },
    { name: './ContentSettings', path: './dsl/ContentSettings.ts' },
    { name: './CodeFileBase', path: './dsl/CodeFileBase.ts' },
    { name: './GenerateContext', path: './context/GenerateContext.ts' },
    { name: './TypeSystem', path: './types/TypeSystem.ts' },
    { name: './validate', path: './app/validate.ts' }
  ],
  outDir: '../../packages/core',
  test: false,
  packageManager: 'pnpm',
  compilerOptions: {
    lib: ['DOM', 'ESNext']
  },
  // ES modules only, with no import.meta polyfill: the polyfill imports
  // node:module, node:url and node:path at the top of every entry point, and
  // browser bundlers refuse those. Core's own code does not use import.meta.
  // A `require` still loads it: see `withDefaultCondition` in postBuild.
  scriptModule: false,
  polyfills: { importMeta: false },
  shims: {
    // see JS docs for overview and more options
    deno: true
  },
  package: {
    // package.json properties
    name: '@skmtc/core',
    description: 'Skmtc is a declarative code generation framework',
    version: denoJson.version,
    rootDir: './',
    scripts: {
      test: 'exit 0'
    },
    devDependencies: {
      'openapi-types': '12.1.3',
      valibot: '1.1.0'
    },
    dependencies: {
      '@deno/shim-deno': '^0.19.2'
    },
    license: 'Apache-2.0',
    repository: {
      type: 'git',
      url: 'https://github.com/skmtc/skmtc.git'
    },
    bugs: 'https://github.com/skmtc/skmtc/issues',
    homepage: 'https://skmtc.dev',
    keywords: ['openapi', 'swagger', 'typescript', 'codegen', 'code generator']
  },
  postBuild() {
    // Copy license and readme to output package
    const outputDir = '../../packages/core'

    withDefaultCondition(`${outputDir}/package.json`)

    try {
      const licenseContent = Deno.readTextFileSync('LICENSE')
      Deno.writeTextFileSync(`${outputDir}/LICENSE`, licenseContent)
    } catch {
      console.warn('LICENSE file not found, skipping copy')
    }

    try {
      const readmeContent = Deno.readTextFileSync('README.md')
      Deno.writeTextFileSync(`${outputDir}/README.md`, readmeContent)
    } catch {
      console.warn('README.md file not found, skipping copy')
    }
  }
})
