# skmtc overlay

> Apply OpenAPI Overlay documents to an OpenAPI document and print the
> result. Takes `--openapi` and `--overlay` as openapi-overlays-js does.
> Read-only.

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.2.0.html) is a
document with a list of actions. Each action has a `target`: a JSONPath
into an OpenAPI document. An action does one of three things to each
value that the target finds:

- `update` merges a value of the Overlay into it.
- `copy` merges a value of the OpenAPI document into it.
- `remove: true` removes it.

`overlay` reads an Overlay of version 1.0, 1.1 or 1.2. The `overlay`
field of the document says which.

`overlay` reads an OpenAPI document in JSON or YAML, applies the
overlays in order, and prints the document that results. It needs no
project and no Node.js. The code that applies the overlays is
skmtc-overlays, a Rust crate that is part of the CLI.

`overlay` reads a YAML document as YAML 1.2, as `skmtc generate` does.
So a value that no action names is the same with and without overlays.
[How the CLI reads YAML](generate.md#how-the-cli-reads-yaml) has the
rules. A date with no quotes, such as `2017-07-21`, is a string. YAML
output writes it with quotes. `.inf` and `.nan` become `null`.

`overlay` reads a document that starts with `{` as JSON. It reads what
`JSON.parse` reads, with two exceptions. It refuses a string with half
of a surrogate pair, such as `"\ud83d"`. It refuses a document with
more than 1024 levels.

To apply overlays each time a project generates, list them in the
project config. See [How to apply overlays before
generation](../../using/how-to/apply-overlays.md).

## Synopsis

```
skmtc overlay [document] --overlay <overlay> [--overlay <overlay> ...]
              [--openapi <document>] [--project <project>]
              [--format <format>] [--output <path>] [--strict] [--json]
```

Like `lint`, `overlay` has no interactive Ink variant.

## Arguments

### `[document]`

The OpenAPI document: a path or an http(s) URL. A relative path starts
at the current folder. The name of a file must end in `.json`, `.yaml` or
`.yml`. Give the document here, with `--openapi`, or with `--project`.

## Options

### `--overlay <overlay>`

An Overlay document in JSON or YAML: a path or an http(s) URL. A
relative path starts at the current folder. Give the flag one time for each
overlay. The overlays apply in the order of the flags, each to the
result of the one before it.

### `--openapi <document>`

The OpenAPI document, in place of the `[document]` argument. This is
the flag of openapi-overlays-js.

### `--project <project>`

Use the schema source that the project stores. With no `--overlay`,
`overlay` applies the `overlays` of the project config, so it prints
the document that `skmtc generate <project>` reads. With `--overlay`,
it applies those overlays and not the overlays of the config.

### `-f, --format <format>`

How to write the document: `yaml` or `json`. The default is the format
of the `[document]`.

### `-o, --output <path>`

Write the document to a file, not to stdout.

### `--strict`

Exit 1, and write no document, when an overlay or an action fails.
With `--json`, `document` is then `null`. Without `--strict`, `overlay`
prints each failure on stderr and writes the document with the other
actions applied.

### `--json`

Print one JSON object with the report of each overlay and the document.
It does not go with `--format` or `--output`. See [JSON
output](#json-output).

### `-q, --quiet`

Write the document and nothing else: no errors and no warnings on
stderr.

## What an action does

`overlay` applies the actions in order. Each action applies to the
result of the action before it.

- **`remove: true`** removes each value that the target finds from the
  object or the array that it is in. An `update` or a `copy` of the
  same action does nothing.
- **`update`** gives each value that the target finds the value of
  `update`.
- **`copy`** is a JSONPath that finds one value in the document. The
  action gives each value that the target finds a copy of that value.
  `copy` is a field of Overlay 1.1 and later.
- **A target that finds nothing is not a failure.** `overlay` prints a
  warning for it. This is the usual sign that the document is newer
  than the overlay.

What an `update` or a `copy` does depends on the value that the target
finds. This table is for an Overlay 1.1 or 1.2:

| The target finds | The new value must be | Result |
| --- | --- | --- |
| An object | An object | The members merge. See the list below. |
| An array | Any value | An array adds its items to the end. Any other value becomes one new item. |
| A string, a number, a boolean or `null` | One of these four | The new value takes the place of the old value. |

When a target finds more than one value, all of them must be objects,
all must be arrays, or all must be primitive values.

Two objects merge member by member:

- The object gets each member that only the new value has.
- A string, a number, a boolean or `null` takes the place of one of
  these four.
- An array gets the items of the new array at its end.
- An object merges into an object, by these same rules.
- Any other pair fails. An array cannot take the place of a string.
  For a value of another kind, remove the member in one action. Then
  add it in the next action.

### Overlay 1.0

An Overlay 1.0 differs in three ways:

- It has no `copy`.
- An `update` on a string, a number, a boolean or `null` fails. Point
  the target at the object that holds the value.
- In a merge, a pair that is not two objects or two arrays does not
  fail. The new value takes the place of the old value.

When a target is in another target, the inner one changes first, in
each version.

### Reusable actions

An Overlay 1.2 can hold the fields of an action in
`components.actions`, and use them for more than one target:

```yaml
overlay: 1.2.0
info:
  title: Add an error response
  version: 1.0.0
components:
  actions:
    notFound:
      fields:
        update:
          '404':
            description: Not Found
actions:
  - $ref: '#/components/actions/notFound'
    target: $.paths['/pets/{id}'].get.responses
  - $ref: '#/components/actions/notFound'
    target: $.paths['/owners/{id}'].get.responses
```

An action with a `$ref` has only `$ref`, `target` and `description`.
In the `$ref`, write `~1` for a `/` of the key and `~0` for a `~`.

### Failures

A document that is not an Overlay applies no action. `overlay` checks
the document against the schema of its version:

- `overlay` is a version that starts with `1.0`, `1.1` or `1.2`.
- `info` has a `title` and a `version`, and both are strings.
- `actions` has one action or more. Two actions can be the same:
  `overlay` applies each of them. The schema refuses such a document,
  and the text of the specification does not.
- Each action has a `target` that starts with `$`.
- A field is a field of that version, or its name starts with `x-`. So
  `copy` in an Overlay 1.0 is a failure.
- A `$ref` names a reusable action that `components.actions` has.
- In an Overlay 1.2, `extends` and `$self` have no `#`.

An action fails, and changes nothing, in these cases:

- The `target` or the `copy` is not a JSONPath of RFC 9535. Blank
  space before and after it is not a part of it.
- The target finds a value, and the `copy` does not find exactly one
  value. When the target finds nothing, the action has only the
  warning of a target with no match.
- The new value is not one that the target can take. See the table
  above.
- The target is the root (`$`) and the action is a removal.

These actions do not fail, but they change nothing. `overlay` prints a
warning for each:

- an action with both `update` and `copy`;
- an action with no `update`, no `copy` and no `remove: true`.

`overlay` does not use `extends` or `$self` to find the OpenAPI
document. You give the document.

## JSONPath

A target is a JSONPath query as [RFC
9535](https://www.rfc-editor.org/rfc/rfc9535) defines it. `overlay`
reads all of the RFC, and nothing that is not in it.

| Syntax | Meaning |
| --- | --- |
| `$` | The root. A query must start with it. |
| `.name`, `['name']` | A member of an object. Use the bracket form for a name that is not only letters, digits and `_`, such as `$.paths['/pets']` and `$.info['x-status']`. |
| `.*`, `[*]` | Every member of an object, or every item of an array. |
| `..name`, `..*`, `..[...]` | A match at any depth. |
| `[0]`, `[-1]` | An item of an array. A negative number counts from the end. |
| `[1:3]`, `[::2]`, `[::-1]` | A slice of an array: `[start:end:step]`. |
| `['a','b']`, `[0,1]` | More than one member or item. |
| `[?@.name == 'value']` | Each member or item for which the filter is true. Brackets around the filter are optional: `[?(@.name == 'value')]`. |

In a filter, `@` is the member or item that the filter tests, and `$`
is the root:

- Compare with `==`, `!=`, `<`, `<=`, `>` and `>=`. Each side is a
  string, a number, `true`, `false` or `null`. A side can also be a
  query that finds one value at most, such as `@.name`.
- Join with `&&`, `||` and `!`, and group with brackets.
- A query alone is true when it finds a value. `[?@.deprecated]` is
  true for `deprecated: false` too. Write `[?@.deprecated == true]` for
  the value.
- `length(@.tags)` gives the length of a string, an array or an
  object. `count(@.*)` gives the number of values that a query finds.
  `value(@..id)` gives the value of a query that finds one value.
- `match(@.name, 'get.*')` is true when the pattern matches all of the
  string. `search(@.name, 'get')` is true when the pattern matches a
  part of it. A pattern is an I-Regexp ([RFC
  9485](https://www.rfc-editor.org/rfc/rfc9485)).

These are not JSONPath, and `overlay` refuses them:

| Not JSONPath | Write |
| --- | --- |
| `info.title` | `$.info.title` |
| `$.info.x-status` | `$.info['x-status']` |
| `$.responses[404]` for the key `404` of an object | `$.responses['404']` |
| `@.name === 'a'` | `@.name == 'a'` |
| `@.name == a` | `@.name == 'a'` |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | `overlay` wrote the document. Without `--strict`, an action can have failed. |
| `1` | With `--strict`: an overlay or an action failed. `overlay` wrote no document. |
| `2` | Every other failure: a flag is wrong, `overlay` cannot read the document or an overlay, or it cannot write the result. |

## JSON output

```jsonc
{
  // `true` only with --strict, when an overlay or an action failed.
  "failed": false,
  "overlays": [
    {
      // The path or the URL, as it was given.
      "source": "fixes.yaml",
      // Why no action of this overlay ran, or null.
      "error": null,
      "actions": [
        {
          "target": "$.paths.*.get",
          // How many values the target found.
          "matches": 12,
          // Why the action failed, or null. An action that failed
          // changed nothing.
          "error": null,
          // Why an action that did not fail changed nothing, or null.
          "warning": null
        }
      ]
    }
  ],
  // The document after the overlays. `null` when `failed` is true.
  "document": { "openapi": "3.1.0" }
}
```

## Differences from openapi-overlays-js

A command that runs `overlayjs --openapi <file> --overlay <file>` runs
with `skmtc overlay` in its place. These are the differences:

- A command can have `--overlay` more than one time.
- The document can be an argument, a URL, or the schema source of a
  project.
- The output is JSON for a JSON document. openapi-overlays-js always
  writes YAML. Use `--format yaml` for that.
- `overlay` does not move `info`, `servers`, `paths` and some other
  names to the start, as openapi-overlays-js does. For a JSON document
  and `--format json`, the members of an object stay in the order of
  the document. A YAML document, YAML output and `--json` use the order
  of a JavaScript object. There, a key that is a whole number comes
  before the other keys. The response code `200` is such a key.
- A `remove` finds its targets one time and removes them.
  openapi-overlays-js looks again after each removal, so
  `$.servers[0]` removes every server.
- An `update` on an array adds a value that is not an array as one
  item, as the specification says.
- An action is a removal only for `remove: true`.
- A target is a JSONPath of RFC 9535. openapi-overlays-js reads
  another JSONPath: see the table in [JSONPath](#jsonpath).
- `overlay` checks that the document is an Overlay. An Overlay with no
  `info` applies no action.
- `overlay` reads Overlay 1.1 and 1.2.
- `overlay` prints a failure on stderr and, with `--strict`, exits 1.

## Examples

```bash
# One overlay, YAML to stdout
skmtc overlay openapi.yaml --overlay fixes.yaml

# Two overlays in order, JSON to a file
skmtc overlay openapi.yaml --overlay fixes.yaml --overlay names.yaml \
  --format json --output openapi.fixed.json

# The document that `generate` reads for a project
skmtc overlay --project my-api

# In CI: fail when an action of an overlay fails. A target that finds
# nothing is a warning on stderr, and does not fail the step.
skmtc overlay openapi.yaml --overlay fixes.yaml --strict --output /dev/null
```

## Related

- [How to apply overlays before generation](../../using/how-to/apply-overlays.md)
- [`skmtc generate`](generate.md)
- [skmtc.config.json schema reference](../settings/client-json-schema.md)
