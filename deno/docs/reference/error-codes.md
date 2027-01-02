# Error codes

> Canonical list of parse-issue types, generate-time errors, and CLI
> exit codes. Each entry: when it fires, what message accompanies it,
> and the typical remediation.

The error model is described conceptually in
[`concepts/error-handling-philosophy.md`](../explanation/error-handling-philosophy.md).
This file is the lookup reference for specific codes.

## Find your error

| Where you saw it | What it looks like | Jump to |
|---|---|---|
| `manifest.parseIssues[].type` (OAS source) | `INVALID_SCHEMA`, `INVALID_DEPENDENCY_REF`, `MISSING_*_TYPE`, `UNEXPECTED_PROPERTY`, `INVALID_OPERATION`, … | [OAS parse-issue types](#oas-parse-issue-types) |
| Output of `skmtc generate` (`parseIssues` with `--json`); the manifest on disk keeps the last good run | `RUN_FAILED` | [RUN_FAILED](#run_failed--error) |
| `manifest.parseIssues[].type` (`generate` phase) | `DUPLICATE_NAME` | [DUPLICATE_NAME](#duplicate_name--warning) |
| Thrown on stderr during generate | `Registered definition mismatch: '<X>' in file '<Y>' …` | [Registered definition mismatch](#registered-definition-mismatch) |
| Thrown on stderr during generate | `File '<X>' differs from '<Y>' only in case …` | [Files that differ only in case](#file-x-differs-from-y-only-in-case) |
| Thrown on stderr during generate | `No entry in the stack has the id '<X>'` / `… generator(s) that are not in the stack` | [No entry in the stack](#no-entry-in-the-stack-has-the-id-x) |
| Thrown on stderr during generate | `Insert of a projection of '<X>' for <subject> … the isSupported of '<X>' rejects this subject` | [Insert of a subject that is not supported](#insert-of-a-projection-of-x-for-subject) |
| Thrown on stderr during generate | `A projection of '<X>' has the type '<T>', and the entry of '<X>' has the type '<U>'` | [Projection and entry types](#a-projection-of-x-has-the-type-t-and-the-entry-of-x-has-the-type-u) |
| Thrown on stderr during generate | `Max lookups reached` | [Max lookups reached](#max-lookups-reached) |
| Thrown on stderr during generate | `Ref "<$ref>" not found` / `Ref type mismatch for "<$ref>"` | [Ref not found](#ref-ref-not-found) · [Ref type mismatch](#ref-type-mismatch-for-ref) |
| During `skmtc bundle` or the bundle step of generate | `No matching export … for import` | [Generate-time errors](#generate-time-errors) |
| `manifest.enrichmentWarnings[].type` or the "Enrichment warnings" output block | `UNCONSUMED_ENRICHMENT`, `UNKNOWN_ENRICHMENT_KEY`, … | [Enrichment warnings](#enrichment-warnings) |
| Shell `$?` after a run | exit code `0` / `1` / `2` | [CLI exit codes](#cli-exit-codes) |
| A location string like `paths:/users:post:…` | decoding where an issue occurred | [Issue location strings](#issue-location-strings) |

## Issue levels

Three levels in the parse-issue stream:

- **`error`** — fatal for the affected item. The item is dropped from
  output; consumers of failed refs are cascade-pruned. The CLI exits
  with code 1 when any error-level issue has no `leftOut: true`. An
  issue has `leftOut: true` when it is in an operation that
  [no generator in the stack takes](cli/generate.md#an-invalid-part-of-the-document).
- **`warning`** — a real deviation that was handled. Output is still
  produced; the warning is logged for diagnosis. The CLI exit code is
  unaffected.
- **`debug`** — informational. The parser handled the input
  gracefully and recorded what it assumed or dropped
  (spec-legal-but-lossy or dialect-benign cases). Recorded on the
  manifest like the other levels, but consumers filter `debug` out of
  the default view. The CLI exit code is unaffected.

## OAS parse-issue types

### `INVALID_SCHEMA` — error

**When:** A `tryParseAt`-wrapped per-item parser threw while parsing
a schema component. The schema is dropped from the parsed model.

**Typical message:** the original thrown error's message, prefixed
by location.

**Example location:** `components:schemas:User`

**Remediation:** Read the schema at the indicated location in the
OpenAPI document. The cause is typically:

- Conflicting `allOf` members (incompatible types or constraints)
- Empty `oneOf` / `anyOf` arrays
- An `allOf` merge that needs its own result, when
  `settings.parse.intersections` is `merge`. The message starts with
  `The allOf of "<$ref>" and "<$ref>" is recursive`. Remove the setting:
  with the default, `cycles`, the parser keeps such a reference
  (`OasIntersection`).
- A `not` keyword

[`settings.parse`](settings/client-json-schema.md#settingsparse-optional)
can make the parser read `allOf` members that contradict, and `not`,
another way. `settings.system` is the old, deprecated name of
`settings.parse`, and it still works. To move a project to the new
name, run `skmtc migrate config <project>`.

**Warning-level variant:** in an OpenAPI 3.0 document, an array schema
with no `items` logs `INVALID_SCHEMA` at level `warning`. The message is
`Array schema has no "items" — treating as an array of unknown values`.
The parse continues, and the items are unknown values. In OpenAPI 3.1
and 3.2, `items` is optional. These documents get unknown items and no
issue.

A keyword next to a `$ref` in a one-member `allOf`, `oneOf` or `anyOf`
can also log `INVALID_SCHEMA` at level `warning`. This occurs when the value has the
wrong type, for example `maxLength: '10'` or `required: 'id'`. The message starts
with `Removed invalid <keyword> next to a reference`. The parser
removes that keyword and keeps the reference and its other keywords.

### `INVALID_DEPENDENCY_REF` — error

**When:** A schema or operation referenced a `$ref` target that
failed to parse. The referencing item is cascade-pruned from the
output. An error in one property of a component removes the whole
component, and the parser prunes its consumers too. A broken
parameter in a path-level `parameters` list removes each operation
on the path that it applies to. An operation that declares its own
parameter with the same `name` and `in` stays, without the broken
parameter.

**Typical message:** `Depends on '#/components/schemas/X', removed
because of the error at '<traceId>:<spanId>:parse:components:schemas:X:properties:p': <the
error's message>`. The location and message are those of the error
that started the removal. The location is the same string as the
`location` of that error in `parseIssues`.

**Example location:** `paths./users.post.requestBody`

**Remediation:** Find the *upstream* `INVALID_SCHEMA` issue that
broke the ref target. Fix the upstream schema; the dependent
`INVALID_DEPENDENCY_REF` issues typically resolve on their own. If
the upstream issue is a `DANGLING_REF`, the target does not exist
(see [`DANGLING_REF`](#dangling_ref--error-or-warning)).

**Also when:** In an OpenAPI 3.2 document, a `content` entry has a
`$ref` that does not resolve to an entry in `components.mediaTypes`.
The pointer can be outside `components.mediaTypes`, name an entry that
does not exist, or start a chain of entries that loops back on itself.
The parser removes that content entry and keeps the others. There is
no upstream `INVALID_SCHEMA` issue. Correct the pointer, or add the
entry to `components.mediaTypes`.

**Cascade depth:** transitive. If `Post` references `User` and
`Comment` references `Post`, an error in `User` removes `User` and
prunes both `Post` and `Comment`. Each gets its own
`INVALID_DEPENDENCY_REF`, and each message names the error in
`User`.

### `RUN_FAILED` — error

**When:** The run failed. There are two causes:

- A throw outside the per-item catches. A throw in the `toString()`
  of a generator during Render is an example: that is a bug in the
  generator.
- One or more items that failed during generation. A generator threw,
  or an enrichment value does not match the schema of its generator.
  Each such item has `error` in `results`. The engine runs all other
  items first, so that the issue lists every failure.

The engine returns no artifacts. It keeps the parse issues that it
recorded before the failure, and adds this one issue. The issue
names the phase that failed. It does not claim that the schema is
invalid.

**Where you see it:** the CLI writes no files for a failed run. The
files and the manifest of the last good run stay as they are, so the
manifest on disk does not show this issue. `skmtc generate` prints
it, and with `--json` it is in `parseIssues`.
`.skmtc/<project>/.settings/logs.ndjson` has an `ERROR` line for each
item that failed, with the message and the stack.

**Typical message:** `<phase> phase failed: <the error's message>`,
for example `render phase failed: Cannot read properties of
undefined`. For failed items, the message starts with
`generate phase failed: Generation failed for <n> subject(s):`. Then
it shows each different error one time, with the first five items
that it failed. A wrong enrichment value names its place in
`settings.enrichments`.

**Example location:** `toArtifacts:render`. The location is the
entry and the phase: `toArtifacts`, `toSupportedSubjects` or
`toEnrichmentDefaults`, then `parse`, `generate` or `render`. The
location ends with the id of a generator in three cases:

- An enrichment value does not match its schema.
- Its `toEnrichmentDefaults` threw.
- Its `toVariants` threw, or gave a name that is not a variant name.

After such a throw, the result still has the other defaults.

**Cause:** `cause` holds the error with its stack (see
[manifest format](manifest-format.md#parseissues)). The `protocol`
is the protocol of the input document.

**Remediation:** Read `cause.stack`. A `parse` failure usually means
that Skmtc cannot read the document at all, for example an
unsupported `openapi` version. A `generate` or `render` failure
usually points into generator code or its enrichments.

### `MISSING_OBJECT_TYPE` — debug

**When:** An OAS 3.0 schema has `properties` but no `type: 'object'`.
Skmtc infers the type as `object` and proceeds; the debug issue
records the inference. Fires from the 3.0 parser only — type-less
schemas are valid in 3.1, so the 3.1 parser is silent here.

**Typical message:** `Object has "properties" property, but is
missing type="object" property`.

**Remediation:** Add `type: object` to the schema in the OpenAPI
source. The output is still produced correctly, but explicit typing
is preferred for clarity.

### `MISSING_ARRAY_TYPE` — warning

Same shape as `MISSING_OBJECT_TYPE` but for arrays — schema has
`items` without `type: 'array'`.

### `MISSING_BOOLEAN_TYPE` — warning

Schema has a boolean `default` or `example` without `type: 'boolean'`.

### `EMPTY_PARAMETER` — warning

**When:** An entry in a `parameters` list or in
`components.parameters` is an empty object `{}` or `null`. The list
can be on a path item, an operation or a webhook. The entry has no
data, so Skmtc removes it and parses the other parameters. A `$ref`
entry, or an entry with at least one key, does not get this warning.

Skmtc also logs this warning for a `parameters` field that is `{}` or
`null` instead of a list. The field can be on a path item, an
operation or a webhook. Skmtc reads the field as no parameters.

**Typical message:** `Empty parameter object; skipped` (entry) or
`Empty parameters field; read as no parameters` (field).

**Example location:** `paths:/mi:parameters:0`,
`components:parameters:<name>` or `paths:/mi:parameters` (field)

**Remediation:** Remove the empty entry or the empty field from the
OpenAPI document.

### `MISSING_PARAMETER_SCHEMA` — warning

**When:** A parameter has neither `schema` nor `content`. OpenAPI
requires one of the two. Skmtc keeps the parameter and gives it the
empty schema `{}`, which allows any value. Generators read it as an
unknown schema, and the operation still generates. A parameter with
`schema` or `content` does not get this warning. All three versions
(3.0, 3.1 and 3.2) log it.

An OpenAPI 3.2 `in: querystring` parameter
without `content` is an
[`INVALID_PARAMETER`](#invalid_parameter--error-or-warning) error
instead.

**Typical message:** `Parameter 'home_street' in path has neither
schema nor content; read as an empty schema {}`.

**Example location:** `paths:/home_streets/{home_street}/firms:get:parameters:0`
or `components:parameters:<name>`

**Remediation:** Add a `schema` to the parameter in the OpenAPI
document, for example `schema: { type: string }`.

### `MISSING_HEADER_SCHEMA` — warning

**When:** A header object has neither `schema` nor `content`. The
header follows the parameter rules, so Skmtc does the same as for
[`MISSING_PARAMETER_SCHEMA`](#missing_parameter_schema--warning): it
keeps the header and gives it the empty schema `{}`.

**Typical message:** `Header 'X-Rate-Limit' has neither schema nor
content; read as an empty schema {}`.

**Example location:** `paths:/pets:get:responses:200:headers:X-Rate-Limit`
or `components:headers:<name>`

**Remediation:** Add a `schema` to the header in the OpenAPI document.

### `MISSING_RESPONSES` — warning

**When:** An operation or webhook has no `responses`, or `responses`
is `null`. Skmtc keeps the operation and reads it as an operation
with no documented responses. Generators get no responses for it.
`responses` is required in OpenAPI 3.0 and optional in 3.1 and 3.2.
All three versions log this warning. A `responses: {}` logs nothing.

**Typical message:** `Operation has no responses; read as no
documented responses`.

**Example location:** `paths:/pets:post:responses`

**Remediation:** Add the operation's responses to the OpenAPI
document if generators must make response types for it.

### `MISSING_INFO` — warning

**When:** The document has no `info` object, `info` is `null`, or
`info` is not an object. Skmtc reads it as an empty title and
version, and parses and generates the operations as usual. Skmtc
also logs this warning for each of `info.title` and `info.version`
that is absent or not a string, and reads that field as `''`. The
YAML number `version: 1.0` is not a string. `info`, `title` and `version` are
required in OpenAPI 3.0, 3.1 and 3.2.

**Typical messages:** `Document has no info object; read as empty
title and version`, `Info has no string title; read as ''`.

**Example locations:** `info`, `info:version`

**Remediation:** Add `info` with a string `title` and `version` to
the OpenAPI document. Generators that print the title get an empty
one until you do.

### `MISSING_PATHS` — warning

**When:** An OpenAPI 3.0 document has no `paths` object, or `paths`
is `null`. Skmtc reads it as a document with no operations. It
parses the webhooks and components as usual. `paths` is required in
OpenAPI 3.0 and optional in 3.1 and 3.2. Only 3.0 documents log this
warning. A `paths: {}` logs nothing.

**Typical message:** `Document has no paths object; read as no
operations`.

**Example location:** `paths`

**Remediation:** Add `paths` to the OpenAPI document. If the
document has no operations, write `paths: {}`.

### `MISSING_STRING_TYPE` — warning

Schema has a string `default`, `example`, string-only `enum`, or a
recognized string `format` (`date`, `date-time`, etc.) without
`type: 'string'`.

### `UNEXPECTED_PROPERTY` — warning

A schema has properties that aren't part of the OAS 3.0 spec
position. Skmtc ignores the unknown keys but logs them.

**Typical message:** `Unexpected property '<key>' at <location>`.

**Remediation:** Either fix the OpenAPI document (rename or remove
the property) or accept that the property is being ignored. Common
sources are vendor extensions written without the conventional
`x-` prefix.

**Also when:** An OpenAPI 3.2 Media Type Object has `encoding` together
with `prefixEncoding` or `itemEncoding`. The spec does not allow
`encoding` next to them. The location names `encoding`. The parser
keeps all three fields. Remove `encoding` or the other two fields.

### `INVALID_OPERATION` — error or warning

**When:** A path operation (`tryParseAt`-wrapped per-method parser)
threw. The single `(path, method)` pair is dropped; the rest of the
document continues to parse. Webhook operations fire the same code
through the same isolation.

Parse also logs this code for a bad `servers` entry at the document,
path item, operation or webhook level. A bad entry is not a Server
Object, or its `url` is not a string. Parse drops only that entry and
continues with the operations. A `servers` field that is not an array
(an object or a string) gets one error at `servers`, with the message
`"servers" must be an array; left out`. Parse reads the field as no
servers and continues with the operations.

Parse also logs this code for an operation or webhook that a broken
path-level parameter applies to. Each broken entry first gets an
[`INVALID_PARAMETER`](#invalid_parameter--error-or-warning) error.
The entry applies to every operation on the path, unless the
operation has an inline parameter with the same `name` and `in`.
That parameter overrides the entry, and Skmtc keeps the operation.

An entry without a string `name` and `in` applies to every operation
on the path. A path-level `parameters` field that is not a list also
applies to every operation on the path. The exception is `{}` or
`null`: see [`EMPTY_PARAMETER`](#empty_parameter--warning). The
message is `Path-level parameter <location> failed to parse:
<message>`. The `<location>` is the place of the entry in the
document, for example `paths:/items:parameters:0`.

Parse also drops an operation or webhook when its
effective security names a scheme it cannot use. The effective
security is the operation's own `security`, or the root `security`
when the operation has none. `security: []` inherits nothing, and an
empty requirement `{}` names no scheme, so neither drops anything.
The messages are:

- `Requires security scheme '<name>', which failed to parse`: the
  scheme is in `components.securitySchemes` but has its own
  [`INVALID_SECURITY_SCHEME`](#invalid_security_scheme--error) error.
- `Requires security scheme '<name>', which is not defined in
  components.securitySchemes`: no scheme has that name.
- `Inherits root security, which is not a list of security
  requirement objects`: the root `security` has the wrong shape.
- `Inherits root security, which requires security scheme '<name>',
  …`: the root `security` has one of the two scheme problems above.

One message names all the schemes of one kind. Parse also drops an
operation when its `security` is not a list. The same occurs when an
entry does not map each scheme name to a list of scopes.

A root `security` with one of these problems logs this code as a
`warning` at `security`. Parse leaves the root `security` out of the
document and drops the operations that inherit it.

A scheme of type `mutualTLS` does not drop its operations. Skmtc does
not parse this type yet, so the scheme logs `INVALID_SECURITY_SCHEME`
and parse keeps its operations.

**Example location:** `paths:/accounts:post` (operation),
`servers:1` (servers entry), `security` (root `security`)

**Remediation:** Read the operation at the indicated location.
Causes mirror `INVALID_SCHEMA` (bad `requestBody`, malformed
parameters, etc.). If the message names a path-level parameter, fix
that parameter: it drops each operation it applies to. For a
`servers` entry, make the entry a Server Object with a string `url`,
or remove it. Make a `servers` field an array.

A `responses` that is not
an object (an array, a string, a number) also drops the operation.
The message is `"responses" must be an object of status codes, got
<type>`. An operation without `responses` is not an error: see
[`MISSING_RESPONSES`](#missing_responses--warning).

For a security message, fix or define the scheme that the message
names. For a shape problem, make `security` a list of objects. Each
object maps a scheme name to a list of scopes.

### `UNSUPPORTED_OPERATION_METHOD` — warning

**When:** An OpenAPI 3.2 path item or webhook has an
`additionalOperations` entry. Skmtc does not model methods outside
the fixed path item fields, so it drops the operation and logs one
warning for each entry.

**Example location:** `paths:/files:additionalOperations:COPY`

**Remediation:** None is necessary if you do not need the operation.
No generator renders a custom method yet.

### `INVALID_PARAMETER` — error or warning

**When (error):** A parameter failed to parse, and Skmtc dropped it:

- A reusable parameter under `components.parameters` failed to parse
  via `tryParseAt`. Any operation that `$ref`s it surfaces a cascading
  `INVALID_DEPENDENCY_REF`.
- An OpenAPI 3.2 `in: querystring` parameter does not have exactly one
  `content` media type, or has a `schema`. The operation keeps its other
  parameters.
- A path-level parameter failed to parse, or the path-level
  `parameters` field is not a list. A `{}` or `null` field is not an
  error. See [`EMPTY_PARAMETER`](#empty_parameter--warning). This
  applies to webhooks too. Skmtc drops each operation that the
  parameter applies to, with an
  [`INVALID_OPERATION`](#invalid_operation--error-or-warning) error, and keeps
  the other operations. The location is `paths:<path>:parameters:<index>`,
  or `paths:<path>:parameters` for a broken field.

**When (warning):** An OpenAPI 3.2 operation, together with its path
item, has more than one `in: querystring` parameter, or has an
`in: querystring` parameter and an `in: query` parameter. Skmtc keeps
the parameters. The check reads only inline parameters, not `$ref`
parameters.

### `INVALID_RESPONSE` — error

**When:** A response entry (under an operation's `responses` map)
failed to parse via `tryParseAt`. The single `(status, response)`
pair is dropped.

### `INVALID_REQUEST_BODY` — error

**When:** An entry under `components.requestBodies` failed to parse
in `tryParseAt`. Skmtc drops that entry and keeps the other entries
and the operations. Examples: the entry is `null`, its `content` is
absent or `null`, or its schema has an empty `oneOf` or `anyOf`.

**Example location:** `components:requestBodies:UpdatePet`

**Remediation:** Fix the entry in the OpenAPI document. Until you
do, the artifact of an operation that references the entry by
`$ref` fails with `Ref "…" not found`. Only that artifact fails.

### `INVALID_HEADER` — error

**When:** An entry under `components.headers` failed to parse in
`tryParseAt`. Skmtc drops that entry and keeps the other entries and
the operations. Examples: the entry is `null`, or its schema has an
empty `oneOf` or `anyOf`. When a header inside a response has one of
these errors, Skmtc drops that response as `INVALID_RESPONSE`.

**Example location:** `components:headers:X-Trace-ID`

**Remediation:** Fix the entry in the OpenAPI document. Until you
do, the artifact of a response that references the entry by `$ref`
fails with `Ref "…" not found`. Only that artifact fails.

### `INVALID_SECURITY_SCHEME` — error

**When:** A security scheme under `components.securitySchemes`
failed to parse via `tryParseAt`. The single scheme is dropped; the
rest of the record continues to parse. Parse also drops each operation
or webhook that requires the scheme, with an `INVALID_OPERATION`
error. See its [security case](#invalid_operation--error-or-warning).

**Remediation:** Read the security scheme at the indicated location.
The scheme must be a valid OAS `http` / `apiKey` / `oauth2` /
`openIdConnect` object.

### `INVALID_EXAMPLE` — warning

**When:** An `example` value doesn't conform to its declared schema
(e.g., a number-typed `example` on a `type: array` schema). The
example is dropped; the schema is otherwise unchanged.

**Also when:** An `example` on a union, an intersection or a schema
with no type is not a JSON value. An example is a `Date`, which a YAML
reader can give for `example: 2024-01-15`.

**Also when:** The `examples` keyword of a 3.1 or 3.2 schema is not an
array of JSON values. The parser removes it, and the schema has no
`examples`. An empty array gives no `examples` and no warning.

**Also when:** An OpenAPI 3.2 Example Object has two value fields
that the spec does not allow together. `value` cannot be next to
`dataValue`, `serializedValue` or `externalValue`. `serializedValue`
cannot be next to `externalValue`. The parser keeps one field by the
order `dataValue`, `value`, `serializedValue`, `externalValue`, and
removes the other. The location names the removed field.

### `INVALID_DEFAULT` — warning

**When:** A schema's `default` value doesn't conform to its
declared type (e.g., a string default on an enum that has no
matching member, or a non-array default on an array schema). The
default is dropped; the schema is otherwise unchanged. The parser also
removes a `default` on a union or an intersection that is not a JSON value.

### `INVALID_FORMAT` — debug

**When:** A number or integer schema's `format` isn't one the
internal representation can hold (`format` is an open vocabulary —
for example `decimal`). The format hint is dropped; the type
proceeds without it. Recorded at `debug` because the dropped hint is
informational, not a correctness issue.

**Typical message:** `Invalid format: <format>`.

### `UNEXPECTED_FORMAT` — reserved

Declared in the `OasIssueType` union but not currently logged from
any parser. Reserved; if you encounter this in a manifest, it's from
a build of `@skmtc/core` newer than this doc.

### `INVALID_NULLABLE` — warning

**When:** A schema's `nullable` field conflicts with its other
type constraints (e.g., `nullable: true` on a schema that has no
type). Skmtc degrades gracefully and produces a warning.

### `EXAMPLE_AND_EXAMPLES_DEFINED` — warning

**When:** A parameter, a header or a media type defines both `example`
and the `examples` map. The spec does not allow both. Skmtc keeps
`examples` and drops `example` when at least one entry of the map is a
`$ref`, or has a `value`, an `externalValue` or, in OAS 3.2, a
`dataValue`. If no entry has one of these, or the map is empty, Skmtc
keeps `example` and drops the map. A `serializedValue` alone does not
count. The message says which one Skmtc used.

A schema in an OAS 3.1 or 3.2 document can have both `example` and the
`examples` array. Skmtc keeps both and does not log this code.

### `INVALID_ENUM` — warning

**When:** One of these:

- An `enum` member does not agree with the schema's type. An example is a
  number in the `enum` of a `type: string` schema. The parser removes the
  full `enum` list. The schema then has no enum constraint.
- An `enum` has a `null` member, but the schema is not nullable. A `null`
  member does not make a schema nullable. The parser removes only the
  `null` member, and the message is `Removed null from enum: the schema is
  not nullable`.
- `null` is the only member of an `enum`, and the schema is not nullable. The
  parser removes the full `enum` list, because an enum with no member allows
  no value. The message is `Removed enum: null is its only member, and the
  schema is not nullable`.

A nullable schema can hold a `null` member. It is nullable without one too.

**Remediation:** Fix the incorrect enum member in the OpenAPI source,
so that each member agrees with the schema's type. If the value can be
null, make the schema nullable: `nullable: true` in 3.0, or `"null"` in the
`type` array in 3.1 and 3.2.

### `INVALID_TAG_PARENT` — warning

**When:** The `parent` of an OpenAPI 3.2 tag names a tag that is not
in the top-level `tags` list. Or, the chain of `parent` values from
the tag goes back to the same tag (a cycle). The parser removes
`parent` from the tag and keeps all other fields. In a cycle, each tag on the
cycle loses its `parent`.

**Example location:** `tags:2:parent`

**Remediation:** Point `parent` at the `name` of another tag in the
top-level `tags` list, and make sure no tag is its own ancestor.

### `INVALID_TAG` — warning

**When:** An entry of the top-level `tags` list is not an object, or
its `name` is not a string. Skmtc leaves the entry out and keeps the
other tags. When `tags` is not an array, Skmtc reads the document as
a document with no tags and logs one warning at `tags`. Operations
keep the tag names that they list, also the names of tags that
Skmtc left out.

Skmtc also checks the `tags` of each operation and webhook, and
always keeps the operation or webhook. A `tags` that is a string that
is not empty becomes a list with that one tag. Skmtc does not split
the string, and logs one warning at `tags`. When `tags` is a different
value that is not an array, the operation or webhook has no tags,
and Skmtc logs one warning. Skmtc leaves out an entry that is not a
string. It keeps the other entries and logs one warning at the index
of the entry.

**Typical messages:**

- `Tag is not an object with a string name; left out`
- `"tags" must be an array; left out`
- `"tags" must be an array; read the string as one tag`
- `Operation tag is not a string; left out`

**Example location:** `tags:3`, `paths:/pets:get:tags:1`

**Remediation:** Give each tag a string `name`, and write `tags` as
a list.

### `INVALID_DESCRIPTION` — warning

**When:** The `summary` or the `description` of an object that is not
a schema is present, but is not a string. Skmtc checks these objects:
operation, webhook, path item, parameter, header, request body,
response, example, link, server, server variable, security scheme and
tag. Skmtc also checks the `description` of the info object.
Skmtc leaves out that field and keeps the object. Skmtc does not change
the value to a string.

**Typical messages:**

- `"description" is not a string; left out`
- `"summary" is not a string; left out`

**Example location:** `paths:/token-price:get:description`

**Remediation:** Write `summary` and `description` as strings. Move
other content, such as a list of parameters, to the fields that the
OpenAPI specification defines for it.

### `INVALID_EXTERNAL_DOCS` — warning

**When:** An `externalDocs` value is not an object, has no string
`url`, or has a `description` that is not a string. A `null` value
also gets this warning. Skmtc leaves out that `externalDocs`
object and keeps its parent: the document, a tag, an operation, a
webhook or a schema. Skmtc can copy the `externalDocs` of a oneOf
or anyOf schema to each member. Then it logs the warning for each
member.

**Typical message:** `External docs object is invalid (Invalid key:
Expected "url" but received undefined); left out`.

**Example location:** `tags:1:externalDocs`

**Remediation:** Add a string `url` to the `externalDocs` object, or
remove the object.

### `WILDCARD_MEDIA_TYPE` — warning

**When:** A response or request body has a `content` map with a
`*/*` key and no JSON media type. The schema under `*/*` is an object,
array, union, intersection or `$ref`. The lookups without a media type
(`OasResponse.toSchema()`, `OasOperation.traverse`) then read that
schema as JSON, but the document does not say the format of the body.
There is one issue for each response or body, at its `content` key.
A common source is springdoc, which writes `*/*` for every response.
A Swagger 2.0 document converted by `@skmtc/swagger2openapi` 0.1.4 or
later keeps `*/*` only for a response with no `produces` and a scalar
or untyped schema.

**Remediation:** Name the media type in the source document, for
example `application/json`, or `produces` in Swagger 2.0.

### `NO_JSON_MEDIA_TYPE` — debug

**When:** No lookup without a media type reads the body, and its
`content` keys include a range. The range is `application/*`, or `*/*` with
a schema that does not say the body is JSON. That schema is a string, a number, a
boolean or a schema with no type (`{}`). A `string` is usually a text body,
or a file with `format: binary`.

The format of the body is unknown. Read it with an explicit media
type: `toSchema('*/*')`. A body with only specific non-JSON types
(`multipart/form-data`, `application/octet-stream`, `text/plain`)
logs no issue.

A media type counts as JSON when its type and subtype, with
parameters removed, are `application/json` or end in `+json`
(`application/json;v=1.0`, `application/vnd.api+json`,
`application/problem+json`). `text/json`, `application/x-ndjson` and
names without the suffix, such as `application/vnd.goa.error`, do not.

### `BINARY_IN_TEXT_POSITION` — warning

**When:** A string schema has `format: binary`, and it is in a position
where the value can only be text. A string with `format: binary` is a
file, and such a position cannot carry a file. Skmtc reads the string
as a plain string: the parsed schema has no `format`. There is one
issue for each string, at the string. The message gives the pointer of
the text position.

A text position is one of these, in an operation under `paths`:

- The `schema` of a request body or of a response with a media type
  of text:
  - JSON: `application/json`, a name that ends in `+json`,
    `application/x-ndjson`, `application/jsonl` and `text/json`.
  - `application/x-www-form-urlencoded`.
  - XML: `application/xml`, `text/xml` and a name that ends in `+xml`.
  - `text/*`.
- The `schema` of a query, path, header or cookie parameter, and of a
  response header.
- The `content` of a parameter or of a response header, with one of
  the media types of text.

Each other media type can carry bytes, and Skmtc keeps the format
there: `multipart/form-data`, `application/octet-stream`, `image/png`,
`application/pdf` and the range `*/*`. A string in a multipart body
stays a file at any depth.

A schema that a `$ref` points at, such as a component, is in each
position that uses it, through any number of `$ref`s:

| Positions that use the schema | Result | Issue |
|---|---|---|
| Only text positions | A plain string | Yes |
| Only positions that can carry bytes | A file (`format: binary`) | No |
| Both | A file (`format: binary`) | Yes. The message says that the string stays a file |
| No operation: a webhook only, or nothing | As written | No |

In OpenAPI 3.1 and 3.2, a string with
`contentMediaType: application/octet-stream` and no `format` is the
same file, and Skmtc reads it the same way.

**Typical message:** `A string with format "binary" is a file, and the
value at '#/paths/~1avatars/put/requestBody/content/application~1json/schema'
can only be text. It is read as a plain string.`

**Example location:**
`paths:/avatars:put:requestBody:content:application/json:schema:properties:avatar`

**Remediation:** When the API takes the file as base64 text, write
`format: byte`. When it takes the bytes, give the body a media type
that can carry them, such as `multipart/form-data` or
`application/octet-stream`. When the value is text, remove the
`format`.

### `SCHEMA_KEPT_AS_WRITTEN` — warning

**When:** A schema has `readOnly` or `writeOnly` properties, and Skmtc
makes no request form and no response form of it. The schema is one
model, with each property as the document has it. So a request type can
have a `readOnly` property. There is one issue for each such schema that
a form would change. The message gives one of three reasons:

- A place with no side refers to the schema. That is a webhook, a
  callback, or a component that no operation uses.
- A `$ref` points to a place below the schema, such as
  `#/components/schemas/Record/properties/id`.
- A discriminator names one of the `readOnly` or `writeOnly` properties.

Each reason applies also through a schema that refers to this one: a
schema that stays as written keeps what it refers to as written. See
[Schemas that stay as written](../concepts/the-three-phases.md#schemas-that-stay-as-written).

**Remediation:** For a `$ref` to a place below the schema, make the
place a component of its own and refer to it by its name. For a webhook
or a callback, give it a schema of its own. For a discriminator, remove
the keyword from the property. `skmtc lint` finds each case before a
run: see [OpenAPI edge cases](./openapi-edge-cases.md).

### `ALLOF_CONTRADICTION` — warning

**When:** The members of an `allOf` contradict, and `skmtc.config.json` sets
`settings.parse.allOf` to `latestWins`. The parser keeps the value of
the later member. There is one issue for each schema. The message
names the keywords that contradict.

**Remediation:** Make the `allOf` members agree in the source
document. If the values of the later member are correct, no action is
necessary. With the default, `strict`, the schema fails with
`INVALID_SCHEMA`. See
[`settings.parse`](settings/client-json-schema.md#settingsparse-optional).

### `ANYOF_AS_UNKNOWN` — warning

**When:** `skmtc.config.json` sets `settings.parse.anyOf` to `unknown`,
and the parser reads an `anyOf` as any value. The schema keeps its
other keywords, without the `anyOf` members. There is one issue for
each schema.

**Remediation:** If any value is correct for the schema, no action is
necessary. To get a union, set `settings.parse.anyOf` to `union`
(the default), or remove it. See
[`settings.parse`](settings/client-json-schema.md#settingsparse-optional).

### `DANGLING_REF` — error or warning

**When:** A `$ref` names nothing in the document. There is one issue
for each place that has the `$ref`. The location is that place.

A remote `$ref`, one that does not start with `#`, also names nothing.
Core does not fetch other files. Bundle the files into one document
before you run Skmtc.

A `$ref` in a loop of `$ref`s also names nothing. In a loop, `A` is a
`$ref` to `B`, and `B` to `A`. The chain never gets to a component that
is not a `$ref`. The issue is at the `$ref`s of the loop. A `$ref` that leads
into the loop does not get one. When the parser removes a `$ref` of the
loop, the rest of the loop and the items that refer to it get an
`INVALID_DEPENDENCY_REF`.

- **error:** `settings.parse.danglingRefs` does not list the kind of
  the `$ref`. The default list is empty. The parser removes the item
  that has the `$ref`. Each item that refers to that item gets an
  `INVALID_DEPENDENCY_REF`.
- **warning:** `settings.parse.danglingRefs` lists the kind of the
  `$ref`. The `$ref` stays. When a generator resolves it, core throws a
  `DanglingRefError`.

The kinds are `schema`, `parameter`, `requestBody`, `response`,
`header`, `securityScheme`, `example`, `link` and `allOfMember`.

Core merges the members of an `allOf` during the parse, so a generator
does not see them. A member names nothing when no schema has its name,
or when it leads into a loop of `$ref`s. When a member names nothing and the list has
`allOfMember`, core leaves the member out of the merge and gives a
warning. The model then has no properties from that member. When the
list does not have `allOfMember`, core gives an error, and the parser
removes the item that has the `allOf`. The location is that item.

`settings.parse.intersections` can keep a `$ref` out of the merge. Such
a `$ref` is of the kind `schema`, and a generator sees it.

Core also merges in a `oneOf` or an `anyOf`: the `allOf` of a member,
and each member with the keywords next to the union. The same rule
applies to these `$ref`s. The location is the item that has the union.

**Typical messages:**

- `Ref "#/components/schemas/X" names nothing in the document, so what holds it is removed. To keep it, list 'schema' in parse.danglingRefs.`
- `Ref "#/components/schemas/X" names nothing in the document. It is kept (parse.danglingRefs lists 'schema'), and resolving it throws DanglingRefError.`
- `Ref "#/components/schemas/X" names nothing in the document. It is left out of the allOf merge (parse.danglingRefs lists 'allOfMember').`
- `Ref "#/components/schemas/X" names nothing in the document. Core resolves it while it parses, so what holds it is removed.`
- `Ref "./common.yaml#/components/schemas/X" points outside the document; bundle the files into one document first, so what holds it is removed. To keep it, list 'schema' in parse.danglingRefs.`
- `Ref "#/components/parameters/P2" leads into a loop of $refs (#/components/parameters/P2 → #/components/parameters/P1 → #/components/parameters/P2) and never reaches a component, so what holds it is removed. To keep it, list 'parameter' in parse.danglingRefs.`

**Remediation:** Add the target to `components` in the source
document, or correct the `$ref`. To keep the items that have the
`$ref`, list its kind in `settings.parse.danglingRefs`, and use
generators that catch `DanglingRefError`. To find the error, use
`DanglingRefError.is(error)`, not `instanceof`: a generator bundle can
have a different copy of `@skmtc/core`. See
[`settings.parse`](settings/client-json-schema.md#settingsparse-optional).

### `REF_TYPE_MISMATCH` — error

**When:** A `$ref` names an item in `components` of a different kind
than its place needs, for example a request body with
`$ref: '#/components/schemas/Pet'`. There is one issue for each place
that has the `$ref`. The location is that place. The parser removes the
item that has the `$ref`, because it gives a generator only what the
place promises. The item that the `$ref` names stays.
`settings.parse.danglingRefs` does not apply.

A place outside `components` has one kind: the kind of the first `$ref`
that points to it. A `$ref` of a different kind to the same place gets
this issue.

**Typical message:**
`Ref type mismatch for "#/components/schemas/Pet". Expected a ref into "components/requestBodies" but it names one in "components/schemas", so what holds it is removed.`

**Remediation:** Correct the `$ref` so that it names an item of the
correct kind, for example `#/components/requestBodies/Pet`.

### `DUPLICATE_NAME` — warning

**When:** In the `generate` phase, two definitions have one name in the
scope where the language takes a name as one definition. The scope is a
file for TypeScript and Python, and a folder for Go, Java, Kotlin, C# and
Blood.
With
`settings.generate.deduplicate` set to `increment` (the default), the
second definition gets a counter, and the run goes on. The two can be
two models, two operations, or an inline definition and a model or an
operation. They can also be a model and an Index, or another definition
that its params name.

There is one issue for each definition that got a counter
and that the run uses. Its `location` is the generator key of that
definition, for example `@skmtc/gen-typescript|audit_log|main`. For an
inline definition, the `location` is the generator key of the
definition that has the name.

In a language whose file holds one declaration, two definitions can
also have one file. The message then names the file.

This issue comes from the `generate` phase and not from the parse. The
manifest lists it after the parse issues.

**Typical message:**
`'@skmtc/gen-typescript|audit_log|main' and '@skmtc/gen-typescript|AuditLog|main' both have the name 'AuditLog' in '@/types/auditLog.generated.ts', so '@skmtc/gen-typescript|audit_log|main' has the name 'AuditLog2'. …`

For an inline definition:
`An inline definition and '@skmtc/gen-go-json|TransferAmount|main' both have the name 'TransferAmount' in '@/models', so the inline definition has the name 'TransferAmount2'. …`

**Remediation:** If the names with the counter are acceptable, no
action is necessary. The order of the document decides which
definition gets the counter: `components.schemas` for models, and
`paths` and then the methods for operations. The other model can be
one that is in no output, because of `include` or `skip`: the names of
the models come from the document. An operation that its generator
does not take claims no name. A model or an operation always has its
name before an inline definition.

To choose the names, give one of the two definitions
another name. Use the name enrichment of the generator if it has one,
or change `toIdentifierName` in a clone of the generator. To make the
run fail at the second definition, set `settings.generate.deduplicate`
to `none`. See
[`settings.generate`](settings/client-json-schema.md#settingsgenerate-optional).

## Generate-time errors

These aren't `ParseIssue`s — they're exceptions raised during the
Generate phase. They typically appear as per-operation result
`'error'` in the manifest. The exception message and stack are in
the `ERROR` line for the item in `.settings/logs.ndjson` (see
[manifest format: `logs`](manifest-format.md#logs-beside-the-manifest)).

### `Registered definition mismatch`

**Full message format:** `Registered definition mismatch: '<X>' in
file '<Y>'. Cached key '<A>' does not match new key '<B>'`

**When:** Two generators (or two callers within one generator) tried
to register the same identifier at the same `exportPath`. The
strict Driver-path integrity check (`affirmDefinition`) caught the
collision.

Two models or two operations with one name do not give this error by
default. With `settings.generate.deduplicate` set to `increment` (the
default), the second one gets a counter and a
[`DUPLICATE_NAME`](#duplicate_name--warning) warning. They give this
error only when the setting is `none`. The message then ends with the
ways to fix the names. Two webhooks with one name give this error with
each value of the setting. A definition that a generator registers
itself, without `context.claimInlineName`, can also give it.

**Example:** with `deduplicate: none`, generator A's
`toIdentifierName` for a `POST /users` operation produces
`useCreateUsers`. Generator B's `toIdentifierName` for the same
operation also produces `useCreateUsers`. Both want the same
`exportPath`. Collision. With the default, the definition of the
second generator is `useCreateUsers2`.

**Remediation:**

- Identify the two generators by their `generatorKey` values in the
  message.
- Clone one of them.
- Edit its `toIdentifierName` to add a discriminating prefix or suffix
  (e.g., `useCreateUsers` → `useCreateUsersMutation`).

A configuration cause to check before debugging generator code: a
stray variant key beside `main` in the enrichments block (for
example a misspelled variant name) fans out an extra variant, and on
a generator whose naming ignores the variant this surfaces as a key
mismatch. By default it shows as a name with a counter and a
`DUPLICATE_NAME` warning. Check `skmtc.config.json` variant keys first.

### `File '<X>' differs from '<Y>' only in case`

**Full message format:** `File '<X>' differs from '<Y>' only in case.
On a file system that ignores case, as macOS's and Windows' do by
default, they are one file. …`

**When:** Two files of the run have paths that differ only in case. On
a file system that ignores case, the second file replaces the first.
The message ends with the way to fix the paths. There are two cases:

- `settings.generate.fileCase` is `strict`, and the two paths are
  export paths.
- A generator gave one of the paths as written, to `registerInto`,
  `registerJson`, `registerMarkdown` or as a `destinationPath`. This
  case fails with each value of `fileCase`. The fix is to write that
  path in the same case as the other.

With `merge` (the default), core gives no error for two export paths
that differ only in case. The second path is the first one, and the
definitions of both go into one file.

**Remediation:** Give one of the two another path. Change
`toExportPath` in a clone of the generator, or use the name enrichment
of the generator if it has one. To let core put both definitions in
one file, set `settings.generate.fileCase` to `merge`, or remove it.
See
[`settings.generate`](settings/client-json-schema.md#settingsgenerate-optional).

### `No entry in the stack has the id '<X>'`

**Full message format:** `No entry in the stack has the id '<X>'. The
engine reads the enrichments of a generator with the schema of its
entry. … In the stack: <ids>.`

**When:** A generator inserts a definition of generator `<X>`, and the
stack has no entry with that id. The engine reads the enrichments of a
generator with the schema of its entry, so it cannot build the
definition.

**Remediation:** Two causes are possible.

- Generator `<X>` is not in the project. Run `skmtc doctor`. If an
  entry declares a projection of `<X>`, the
  `project-required-generators/<project>` check gives the command that
  adds it. If no entry declares one, run `skmtc install <X> <project>`.
  A generator in the project takes every subject that it supports. To
  stop that for one that you added only for another generator, name it
  in `settings.skip`.
- A projection base and its entry state different ids. Make the `id`
  of each base the `id` of its generator's entry.

### `Insert of a projection of '<X>' for <subject>`

**Full message format:** `Insert of a projection of '<X>' for <subject>
(variant '<V>'): the isSupported of '<X>' rejects this subject. …`

**When:** A generator inserts a definition of generator `<X>` for an
operation, a webhook or a model. The `isSupported` of the entry of
`<X>` gives `false` for that subject and variant. The generator that
inserts can be another generator or `<X>` itself. From core 0.87.0.

**Remediation:** Two causes are possible.

- The generator that inserts takes a subject that `<X>` cannot render.
  Make its `isSupported` take only the subjects that `<X>` supports, or
  render that part without `<X>`.
- The `isSupported` of `<X>` names only the subjects that its
  `transform` starts from. Make it name each subject that `<X>` can
  render, and choose the projection in `transform`.

### `A generator in the stack inserts definitions of <N> generator(s) that are not in the stack`

**Full message format:** `A generator in the stack inserts definitions
of <N> generator(s) that are not in the stack: '<X>' (inserted by
'<Y>'), … Add each one to the stack.`

**When:** Before the run starts. An entry declares the projections
that it inserts (`projections`), and the stack lacks the generator of
one or more of them. The message names each one. The check does not
read the list of an entry that `settings.skip` names. If another
generator inserts a projection of that entry, and the stack lacks a
peer of that projection, the run gives the error above.

**Remediation:** Run the command that `skmtc doctor` gives for
`project-required-generators/<project>`. `skmtc install` and
`skmtc clone` add these generators. You can get this error in a project
that an older CLI made. You can also get it after `skmtc remove`, or
after you edit the project's files.

### `A projection of '<X>' has the type '<T>', and the entry of '<X>' has the type '<U>'`

**When:** A generator inserts a projection, and the entry of the
projection's generator has a different type. An example is a model
projection of a generator that has an operation entry. An entry knows
where to find the enrichments of its own kind of subject only.

**Remediation:** Move the projection to a generator that has an entry of
type `<T>`. Add that generator to the stack. The first generator can
then insert the projection.

### `Max lookups reached`

**Full message:** `Max lookups reached`

**When:** `@skmtc/core` before 0.44.0 threw it from `OasRef.resolve()`
for a loop of `$ref`s, or for a chain of more than 10 `$ref`s. From
0.44.0, a loop of `$ref`s is a
[`DANGLING_REF`](#dangling_ref--error-or-warning), and a long chain
resolves.

**Remediation:** Upgrade `@skmtc/core`. Or find the loop (`A → B → A`)
in the document and point one `$ref` of it at a real component.

### `Ref "<$ref>" not found`

**When:** `OasRef.resolveOnce()` failed to find the target. The
target either was never present in the OAS document or was
cascade-pruned by an earlier `INVALID_SCHEMA`.

**Remediation:**

- Search the OAS document for `<$ref>`. If it's truly missing, add
  the schema definition.
- If the document defines it but the engine can't find it: look in
  `parseIssues` for an `INVALID_SCHEMA` against that ref's target
  — fixing the upstream parse error resurfaces the ref.

### `Ref type mismatch for "<$ref>"`

**Full message:** `Ref type mismatch for "<$ref>". Expected
"<expectedType>" but got "<actualType>"`

**When:** A `$ref` from a position expecting (say) a schema actually
points at a parameter or response. The type-integrity check fired
during `OasRef.resolveOnce()`.

**Remediation:** The OAS document has a wrong-bucket `$ref`. Move
the target to the correct components bucket, or update the `$ref`
to point at the correct existing target.

### `No matching export … for import "<X>"` (during `deno bundle`)

**When:** `deno bundle` failed because of peer-dependency version
skew. Usually `@skmtc/core` has a version in `deno.json` that
doesn't expose the symbol the generator imports.

**Remediation:**

```bash
skmtc doctor --json
```

The `project-core-pin/<project>` check identifies the mismatch and
provides the canonical fix in its `hint` field.

## Enrichment warnings

Reported on `manifest.enrichmentWarnings` (and as an "Enrichment
warnings" block in CLI output) after every run — the audit of
enrichment config that did not do what you intended. Warn-level and
fail-open: output is never affected. Each entry carries a `path` (the
routing key sequence under `skmtc.config.json#settings.enrichments`), a
message, and — for near-miss key typos — a `suggestion`.

### `UNCONSUMED_ENRICHMENT` — warning

A configured routing path that no engine lookup consumed: a typo'd
path, method, or model name, or an entry orphaned when the schema
evolved. Remediation: fix the routing key, or delete the entry if the
subject no longer exists.

### `UNKNOWN_GENERATOR_ID` — warning

A top-level enrichments key that matches no generator in the run.
Remediation: fix the id, or install the generator it targets.

### `UNKNOWN_ENRICHMENT_KEY` — warning

A leaf key the generator's enrichment schema does not declare — the
schema strips it before the generator sees it. The message suggests
the nearest declared key when one is close. Remediation: fix the
spelling, or check the generator's reference page for the declared
shape.

### `SKIPPED_SUBJECT_ENRICHMENT` — info

The entry is addressed correctly, but its operation or model is
excluded by `skip`/`include`. Legitimate during temporary skips;
delete the entry if the skip is permanent.

The audit also gives this line for an entry of a generator that
`settings.skip` names whole. It does so when the run read other entries
of that generator, and not this one. See `SKIPPED_GENERATOR_ENRICHMENT`.

### `SKIPPED_GENERATOR_ENRICHMENT` — info

`settings.skip` names the whole generator, and `settings.enrichments`
has values for it. The run read none of those values.

A skipped generator takes no subject of its own. A different generator
can insert its definitions, and core reads the enrichments of the
skipped generator for each of them. Thus the lines for a skipped
generator are as follows:

| The run read | Lines |
|---|---|
| none of its entries | One `SKIPPED_GENERATOR_ENRICHMENT` line for the generator |
| some of its entries | One `SKIPPED_SUBJECT_ENRICHMENT` line for each entry that no read used |
| all its entries | None |

An entry that no read used is the entry of a subject that no generator
inserted, or a key with an error in it. The line gives the path of the
entry, so make sure that each key is correct.

## CLI exit codes

| Code | Meaning |
|---|---|
| `0` | Success (including documented no-ops, e.g. `clean` on a project with no manifest) |
| `1` | Fatal failure — parseIssue at level `error` without `leftOut: true`, typecheck failed, or other unrecoverable error |
| `2` | Required input missing or invalid — recipe error printed to stderr. Also a named project that did not load (see below) |

Recipe errors at exit code 2 always include:

- An error description
- A `Usage:` line showing the command syntax
- An `Example:` line showing a concrete invocation
- A `Discover:` line pointing at the follow-up command that fetches
  candidate values for the missing argument

The recipe pattern is the "fix it without reading the docs"
contract for agents.

One exit-2 error is not a recipe. If a command names a project whose
folder did not load, stderr shows one line and no `Usage:` line:

```
Project "<name>" did not load: <reason>
```

The reason gives the cause, for example a schema file that is not in
the folder. Repair the folder `.skmtc/<name>/`, then run the command
again. A command for a different project still runs, and
prints the same line as a warning.

## Issue location strings

Locations are stack-trail paths produced by
`StackTrail.toString()`. The format is colon-separated:

```
paths:/users:post:requestBody:content:application/json:schema:properties:email
```

Each segment is one level deeper in the OAS document. The
`StackTrail` accumulates as the parser descends; on issue logging,
the current trail is stringified.

## Common questions

### How do I get every error-level issue from the last run?

```bash
jq '.parseIssues | map(select(.level == "error"))' \
  .skmtc/<project>/.settings/manifest.json
```

`parseIssues` is **always present** in the manifest — an empty
array means no parse issues fired, not "old core version".

### Can I configure which issue types are warnings vs errors?

No. The level is fixed per type. The rationale: error-level
issues kill the affected item; warning-level issues just log. The
classification is intrinsic to the issue's severity, not a user
preference.

If you want stricter parsing (treat warnings as errors), filter
the manifest's `parseIssues` post-hoc in your CI script and exit
non-zero on any warning of your choice.

## Cross-references

- [Error handling philosophy](../explanation/error-handling-philosophy.md) — the two-tier model
- [Refs and resolution](../concepts/refs-and-resolution.md) — how ref errors work
- [Manifest format](manifest-format.md) — the `parseIssues` array structure
- [How to debug a failing generation](../using/how-to/debug-failing-generation.md) — the diagnostic workflow
