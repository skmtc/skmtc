# core/helpers — directory guide

Pure-function utilities shared across the codebase. No
context-dependent state; nothing that touches `GenerateContext`.

**Variant-axis helpers:**

- `withVariant(baseName, variant)` — folds a variant name into an
  identifier name. Returns `baseName` unchanged for `'main'`;
  PascalCases each kebab segment and appends otherwise. Used by
  every variants-aware generator's `toIdentifierName`.
- `toVariantList({opEnrichments, generatorId, operationLabel})` —
  enumerates the variants the engine should fan out over for one
  operation. Throws `"must include a 'main' variant"` when other
  variants are declared without `'main'`, and then
  `"have a variant name that is not valid"` for a key that
  `variantNameRegex` refuses. Called from
  `GenerateContext.#runSubjects`, for every kind of subject.

**Workspace-path helpers** (every reader of `settings.packages` and of
artifact paths goes through these — never re-implement the strip):

- `toWorkspacePath(path)` — the canonical workspace-relative spelling:
  drops a leading `@/` or `./` and a trailing `/`; the workspace root
  itself is `''`. A bare specifier (`zod`, `@tanstack/query`) passes
  through untouched.
- `isUnderRoot({path, rootPath})` — folder containment in canonical
  spelling. A root contains itself and everything below it, never a
  sibling that shares the prefix.
- `matchPackage({path, packages})` — the package roots containing a
  path as `{outermost, innermost}` (roots may nest: a nested root is a
  subpath export). Used by `lang-typescript/toImportModule` and
  `lang-kotlin/toPackageName`.

**Naming and string helpers:**

- `strings.ts` — `capitalize`, `decapitalize`.
- `naming.ts` — `toEndpointName`, `toMethodVerb` (used in
  generator `toIdentifierName` bodies).
- `sanitizePropertyName`, `protectedKeywords` — JS-keyword
  conflict avoidance.
- `parseModuleName`, `refFns`, `isImported`, `formatNumber`,
  `isEmpty`, `isGeneratorName`, `collateExamples`,
  `toResolvedArtifactPath` — narrower-purpose utilities.
- `toSegmentsName(segments)`, `toShortHash(text)` (`segmentNames.ts`) —
  the segments of a pointer as one name, joined by `_`. A segment that is
  not alphanumeric gets a hash of itself. `toModelName` and
  `toInlineSchemaKey` both name with it, so one schema has one name.
- `toSparseRecord()` — an empty record for integer-like keys (HTTP
  status codes). V8 otherwise backs such a record with an array as long
  as its largest key. `toRecordForKeys(keys)` picks it only when a key
  is an array index (`isArrayIndex`), and a plain `{}` otherwise; the
  parsed responses use it.
- `emptyRecord`, `emptyArray` (`empty.ts`) — the one frozen empty record
  and the one frozen empty array that the OAS node classes hold for a
  collection the document leaves out. A new `{}` or `[]` for each instance
  costs about 60 bytes, which was 19% to 27% of a parsed model.
- `isDeepEqual(left, right)` — equality by content, for the Drivers'
  caller options and the keywords next to a reference.
- `getPath(value, path)` — a read by literal keys, own properties only
  (`constructor` or `__proto__` of a plain object is `undefined`); behind
  `GenerateContext.readEnrichment`.
- `setOwn(record, key, value)`, `toOwnChild(record, key)` (`ownKeys.ts`) —
  a write by a name from the document or the config. The key is always an
  own property, `__proto__` too, and nothing inherited is read. Use them
  for every record keyed by such a name.

**Logging / tracing:**

- `tracer.ts`, `ResultsLog.ts` — instrumentation glue.
- `toCountPhrase(count, singular, plural?)` — `1 file`, `2 files`, for
  the phase lines a run logs at INFO.

Each helper has a sibling `.test.ts` file. Variant helpers
specifically:

- `withVariant.test.ts` — `'main'` passthrough, kebab → PascalCase
  joining, multi-segment names.
- `toVariantList.test.ts` — the four classification cases (absent,
  primitive, empty object, populated object) plus the
  missing-`'main'` throw.

Concept doc for the variant axis: `docs/concepts/variants.md`.
