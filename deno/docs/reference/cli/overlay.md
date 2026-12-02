# skmtc overlay

> Apply OpenAPI Overlay documents to an OpenAPI document and print the
> result. Takes `--openapi` and `--overlay` as openapi-overlays-js does.
> Read-only.

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.0.0.html) is a
document with a list of actions. Each action has a `target`: a JSONPath
into an OpenAPI document. It also has an `update` to merge into each
value that the target finds, or `remove: true` to remove that value.

`overlay` reads an OpenAPI document in JSON or YAML, applies the
overlays in order, and prints the document that results. It needs no
project and no Node.js. The code that applies the overlays is
skmtc-overlays, a Rust crate that is part of the CLI.

`overlay` reads a YAML document with the YAML parser that
`skmtc generate` uses. So a value that no action names is the same with
and without overlays. A date, `.inf` and `.nan` keep their types. YAML
output has them as they were. JSON output has what `JSON.stringify`
gives: an ISO date and `null`.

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

- **`update` on an object** merges the members of the value into the
  object. Two objects merge member by member. Two arrays become one
  array, with the new items at the end. Any other value takes the
  place of the old value.
- **`update` on an array** adds to the array. An array adds its items.
  Any other value becomes one new item.
- **`remove: true`** removes each value that the target finds.
- **A target that finds nothing is not a failure.** `overlay` prints a
  warning for it. This is the usual sign that the document is newer
  than the overlay.

These fail, and change nothing:

- an `update` on a string, a number, a boolean or `null`;
- an `update` on an object whose value is not an object;
- a `target` that is not a JSONPath that `overlay` can read;
- an action with no `update` and no `remove: true`;
- a document with no `actions` list.

`overlay` does not read the `extends` field of an overlay.

## JSONPath

A target can use:

| Syntax | Meaning |
| --- | --- |
| `$` | The root. `$.info` and `info` are the same. |
| `.name`, `['name']` | A member of an object. Use the bracket form for a name with a `.` or a `/`, such as `$.paths['/pets']`. |
| `.*`, `[*]` | Every member of an object, or every item of an array. |
| `..name`, `..*`, `..[...]` | A match at any depth. |
| `[0]`, `[-1]` | An item of an array. A negative number counts from the end. |
| `['a','b']`, `[0,1]` | More than one member or item. |
| `[?(@.name == 'value')]` | Each member or item for which the filter is true. |

A filter can compare with `==`, `!=`, `<`, `<=`, `>` and `>=`, join
comparisons with `&&`, `||` and `!`, and group them with brackets.
`@.name` alone is true when the value has a `name` that is not
`false`, `null`, `0` or `''`. A path in a filter that leads nowhere
gives no match, and is not an error.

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
          // Why the action changed nothing, or null.
          "error": null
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
