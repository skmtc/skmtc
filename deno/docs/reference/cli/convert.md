# skmtc convert

> Convert an OpenAPI document to another version of OpenAPI: 2.0, 3.0,
> 3.1 or 3.2, up or down. Read-only.

`convert` reads an OpenAPI document in JSON or YAML and prints it in
the version that `--to` names. It needs no project, no network for a
local file, and no Node.js. The code that converts is skmtc-convert, a
Rust crate that is part of the CLI.

A conversion is a chain of steps between neighbor versions. From 2.0
to 3.2, `convert` runs three steps: 2.0 to 3.0, 3.0 to 3.1, and 3.1 to
3.2. Each step adds a note for each thing that it changed in a way you
must know. `convert` prints the notes on stderr, so stdout holds only
the document.

A note has one of two levels:

- **`Note`**: the document changed, and it keeps all of its meaning.
- **`Warning`**: the target version cannot say something. `convert`
  removed it, or kept it only as an `x-` extension.

`convert` reads a YAML document with the YAML parser that
`skmtc generate` uses. A date, `.inf` and `.nan` keep their types. YAML
output has them as YAML values of the same type: a date such as
`2017-07-21` becomes the timestamp `2017-07-21T00:00:00.000Z`. JSON
output has what `JSON.stringify` gives: an ISO date and `null`.

Each output keeps each number as the document wrote it, such as
`9223372036854775807` and `1.0`. This applies to JSON output, YAML
output and the `document` of `--json`, from a JSON or a YAML document.
YAML output writes an exponent with a dot and a sign, such as `1.0e+3`
for `1e3`, because a YAML 1.1 reader loads `1e3` as a string. A number
in a notation that only YAML has, such as `0x1F`, becomes its decimal
value, such as `31`. A YAML document can have a number that is too large
for a JavaScript number, such as `1e400`. It becomes `.inf` in YAML
output and `null` in JSON output.

`convert` reads a document that starts with `{` as JSON. It refuses a
string with half of a surrogate pair, such as `"\ud83d"`. It refuses a
document with more than 1024 levels.

## Synopsis

```
skmtc convert [document] --to <version>
              [--project <project>] [--format <format>] [--output <path>]
              [--strict] [--json] [--quiet]
```

Like `overlay`, `convert` has no interactive Ink variant.

## Arguments

### `[document]`

The OpenAPI document: a path or an http(s) URL. A relative path starts
at the current folder. The name of a file must end in `.json`, `.yaml` or
`.yml`. Give the document here or with `--project`, not with the two.

The document must say which version it has: `swagger: "2.0"`, or an
`openapi` field with a 3.0, 3.1 or 3.2 version.

## Options

### `--to <version>`

The version to convert to: `2.0`, `3.0`, `3.1` or `3.2`. This flag is
necessary. `convert` also reads `2` as 2.0, `3` as 3.0, and a full
version such as `3.0.3` as 3.0.

The converted document gets the newest patch of the version: `2.0`,
`3.0.4`, `3.1.2` or `3.2.0`. A document that has the version already
keeps its version field. `convert` writes its text as it read it, with
its comments and its layout, when the output has the format of the
document. With `--format` for the other format, it writes the same
document in that format.

### `--project <project>`

Use the schema source that the project stores, in place of the
`[document]` argument. `convert` does not apply the `overlays` of the
project config. It does not change the project.

### `-f, --format <format>`

How to write the document: `yaml` or `json`. The default is the format
of the text of the `[document]`, not its file name. A `.yaml` file that
holds JSON gives JSON.

### `-o, --output <path>`

Write the document to a file, not to stdout.

### `--strict`

Exit 1, and write no document, when the conversion has a warning. With
`--json`, `document` is then `null`. Without `--strict`, `convert`
prints each warning on stderr and writes the document.

### `--json`

Print one JSON object with the two versions, the notes and the
document. It does not go with `--format` or `--output`. See [JSON
output](#json-output).

### `-q, --quiet`

Write the document and nothing else: no notes and no warnings on
stderr.

## What each step keeps and loses

A conversion up loses nothing in most documents. A conversion down
keeps what it can as `x-` extensions, and prints a warning for each
one. A step up reads only some of those extensions back:

- 3.1 to 3.2 reads back the extensions of the 3.2 fields, such as
  `x-query` and `x-itemSchema`.
- 3.0 to 3.1 reads back `x-webhooks`.
- 2.0 to 3.0 reads back `x-servers`, `x-nullable`, `x-oneOf`, `x-anyOf`
  and `x-not`. It also reads back `x-deprecated` and `x-example` of a
  parameter, and `x-summary`, `x-description` and `x-trace` of a Path
  Item.

The other extensions stay extensions. For example, a 3.1 schema that
goes down to 3.0 and back up keeps `x-id` and `x-patternProperties`,
and does not get `$id` and `patternProperties` back. The
[skmtc-convert README](https://github.com/skmtc/skmtc/blob/main/skmtc-convert/README.md#extensions-that-keep-what-a-down-step-cannot-say)
lists each extension and whether it comes back.

| Step | What changes | What you can lose |
| --- | --- | --- |
| 2.0 to 3.0 | `host`, `basePath` and `schemes` become `servers`. `definitions` and the other top-level lists move to `components`. Body and form parameters become a `requestBody`. `consumes` and `produces` become `content`. | Almost nothing. 3.0 can say what 2.0 says. |
| 3.0 to 3.1 | Schemas get their JSON Schema 2020-12 form: `nullable`, a boolean `exclusiveMinimum` or `exclusiveMaximum`, and the schema `example`. `x-webhooks` becomes `webhooks`. | An `exclusiveMinimum: true` with no `minimum`, and the same for the maximum. |
| 3.1 to 3.2 | The version field. Extensions that have a 3.2 field move to it, such as `x-tagGroups` of Redoc. | The order of the groups in `x-tagGroups`. |
| 3.2 to 3.1 | Fields that only 3.2 has become `x-` extensions, such as the `query` method. | Tools that do not read the extensions do not see those fields. |
| 3.1 to 3.0 | Schemas get their 3.0 form: a type list with `null` becomes `nullable`. `webhooks` becomes `x-webhooks`. | JSON Schema keywords that 3.0 does not have. |
| 3.0 to 2.0 | `servers` becomes `host`, `basePath` and `schemes`. `components` moves to the top-level lists. A `requestBody` becomes a body or form parameter. | All servers but the first, `oneOf`, `anyOf`, callbacks, links, and more than one schema for a body. |

The notes of a run are the exact list for your document. Read them, or
use `--strict` to stop when one of them is a warning.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | `convert` wrote the document. Without `--strict`, the conversion can have warnings. |
| `1` | With `--strict`: the conversion has a warning. `convert` wrote no document. |
| `2` | Every other failure: a flag is wrong, `convert` cannot read the document, the document says no version, or `convert` cannot write the result. |

## JSON output

```jsonc
{
  // The version that the document had: "2.0", "3.0", "3.1" or "3.2".
  "from": "2.0",
  // The version of --to.
  "to": "3.1",
  "notes": [
    {
      // "info", or "warning" when something of the document was lost.
      "level": "warning",
      // Where in the document, as a JSON pointer.
      "pointer": "#/paths/~1pets/get",
      "message": "..."
    }
  ],
  // The converted document. `null` with --strict when a note is a warning.
  "document": { "openapi": "3.1.2" }
}
```

The exit code says if the run failed: `1` when `document` is `null`.

## Examples

```bash
# A Swagger 2.0 document to OpenAPI 3.1, YAML to stdout
skmtc convert swagger.yaml --to 3.1

# Down to 3.0 for a tool that does not read 3.1, JSON to a file
skmtc convert openapi.yaml --to 3.0 --format json --output openapi.3.0.json

# The schema source of a project, with the notes as JSON
skmtc convert --project my-api --to 3.2 --json

# In CI: fail when the conversion loses something
skmtc convert openapi.yaml --to 2.0 --strict --output swagger.yaml
```

## Related

- [`skmtc overlay`](overlay.md)
- [`skmtc lint`](lint.md)
- [`skmtc generate`](generate.md)
