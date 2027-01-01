# skmtc lint

> Check OpenAPI documents with the rules of Spectral's `spectral:oas`
> ruleset. Takes the arguments and flags of `spectral lint`, and writes
> the same output. Read-only.

`lint` reads OpenAPI 2.0 to 3.2 documents in JSON or YAML and reports
their problems. It runs skmtc-lint, a port of
[Spectral](https://github.com/stoplightio/spectral) to Rust that is part
of the CLI. It needs no project, no network and no Node.js.

A command that runs `spectral lint` runs with `skmtc lint` in its
place. The arguments, the flags and their short names, the exit codes
and the output of `--format` are the same. [Differences from
Spectral](#differences-from-spectral) lists where they are not.

## Synopsis

```
skmtc lint [documents...] [--project <project>] [--ruleset <path>]
           [--format <format>] [--output <path>] [--json]
           [--fail-severity <severity>] [--display-only-failures]
```

Like `clean` and `doctor`, `lint` has no interactive Ink variant.

## Arguments

### `[documents...]`

The documents to lint. Each one is a path, a glob, an `http` or `https`
URL, or `-` for stdin. Quote a glob so that the shell does not expand
it. `lint` sorts the documents, and reads stdin last.

When there is no document and no `--project`, the CLI exits with a
recipe error (exit 2).

## Options

### `--project <project>`

Lint the schema source that the project stores in `skmtc.config.json`.
`lint` reads a relative source from the folder that holds `.skmtc/`.

### `-r, --ruleset <path>`

A Spectral ruleset file. Without this option, `lint` uses the file
`.spectral.yaml`, `.spectral.yml` or `.spectral.json` in the current
folder. When there is none, it uses the recommended rules of
`spectral:oas` and says so on stderr.

A ruleset can extend `spectral:oas`, `skmtc:edge-cases` and local files,
turn rules on and off, change severities, and use `overrides`. See [The
`skmtc:edge-cases` ruleset](#the-skmtcedge-cases-ruleset) and [Rulesets
that lint refuses](#rulesets-that-lint-refuses).

### `-f, --format <format>`

How to write the results. One format in a run.

| Format           | Output                                              |
| ---------------- | --------------------------------------------------- |
| `stylish`        | A table for each file. The default                  |
| `json`           | An array of every result                            |
| `text`           | One line for each result                            |
| `github-actions` | Annotations that GitHub shows on the pull request   |

### `-o, --output <path>`

Write the results to a file, not to stdout.

### `-F, --fail-severity <severity>`

Exit `1` when a result has this severity or a higher one: `error` (the
default), `warn`, `info` or `hint`.

### `-D, --display-only-failures`

Write only the results that have the severity of `--fail-severity` or
a higher one.

### `--stdin-filepath <path>`

The path to give the document from stdin. `lint` reads its `$ref`s to
files from there. With this option and no document, `lint` reads stdin.

### `-e, --encoding <encoding>`

The text encoding of the documents: `utf8` (the default), `utf16le`,
`latin1`, `ascii`, `ucs2` or `base64`.

### `--fail-on-unmatched-globs`

Exit `2` when a glob matches no file. Without it, `lint` writes a note
on stderr and continues.

### `--ignore-unknown-format`

Leave out the `unrecognized-format` warning for a document that is not
OpenAPI.

### `-v, --verbose` and `-q, --quiet`

`--verbose` names each document on stderr before `lint` checks it.
`--quiet` writes the results and nothing else.

### `--json`

Write one JSON object to stdout. You cannot use it with `--format` or
`--output`. See [JSON output](#json-output).

### `--show-documentation-url` and `--resolver <path>`

`lint` accepts `--show-documentation-url`, and it changes nothing: the
rules of `spectral:oas` have no page of their own. `--resolver` exits
`2`: `lint` follows `$ref`s to files without one, and cannot run a
JavaScript resolver.

## Exit codes

| Code | Meaning                                                                    |
| ---- | -------------------------------------------------------------------------- |
| `0`  | The lint ran. No result has the severity of `--fail-severity` or higher    |
| `1`  | The lint ran. A result has the severity of `--fail-severity` or higher     |
| `2`  | The lint did not run: an argument is wrong, or a file cannot be read       |

These are Spectral's codes. Other commands exit `1` for a failure that
is not about the arguments. `lint` exits `2` for those, so that `1`
always means that the documents have problems.

## JSON output

```jsonc
{
  "failed": true,              // a result has the severity of --fail-severity or higher
  "failSeverity": "error",
  "ruleset": "spectral:oas",   // or the path of the ruleset file
  "counts": { "error": 1, "warn": 9, "info": 0, "hint": 0 },
  "documents": [
    {
      "source": "/work/openapi.yaml",
      "files": ["/work/openapi.yaml"],   // the document, then the files its $refs lead to
      "counts": { "error": 1, "warn": 9, "info": 0, "hint": 0 },
      "rules": [
        {
          "code": "operation-operationId",
          "severity": "warn",
          "count": 2,                    // the problems of this rule in the document
          "problems": [
            {
              "message": "Operation must have \"operationId\".",
              "path": ["paths", "/a", "get"],
              "line": 5,
              "character": 9
            }
          ]
        }
      ]
    }
  ]
}
```

- `rules` has one item for each rule and severity. Rules with errors
  come first, then the rules with the most problems.
- `problems` has the first 5 problems of the rule. For every result,
  use `--format json`.
- `line` and `character` start at 1. In `--format json` they start at
  0, as in Spectral.
- A problem in a file that a `$ref` leads to has a `source` with the
  path of that file.

For each document this is the report of `POST /v1/lint` of the Skmtc
API.

## The `skmtc:edge-cases` ruleset

`skmtc:edge-cases` is a second built-in ruleset. Spectral does not have
it. Its 43 rules find the places in an OpenAPI 3 document where the
result of `skmtc generate` can surprise you:

- Skmtc removes a schema or an operation (`error`).
- Skmtc leaves a keyword out, or has no decided reading (`warn`).
- The meaning of a schema depends on its position (`warn` or `info`).
  Example: a `readOnly` property in the schema of a request.
- Skmtc reads what the author means, which is not what the OpenAPI
  rules say (`info`).
- Skmtc reads the schema in another form than the document has (`info`).
- A keyword says nothing by the OpenAPI rules, and the document is
  probably wrong (`info`).

Each message names the case and says what Skmtc does with it. It ends with
the address of the entry for its rule. [OpenAPI edge
cases](../openapi-edge-cases.md) has an entry for each rule, with the
reason and with how to change the result.

A message starts with the case in the document. Then it says what Skmtc
does with the case. Where a change to the document is the answer, it
names the change.

The rules for a schema whose meaning depends on its position are
different. Their messages describe the case and name the change, and do
not say what Skmtc does. The entry of each rule has the decision for its
case.

A message can have a list, with a line for each item. Where a parse
setting controls the case, the message has a line for each value of the
setting. `skmtc-not` is an example. The `stylish` and `text` formats
write such a message on one line. The `json` and `github-actions` formats
keep the lines.

`lint` runs these rules only when a ruleset asks for them. To run only
these rules:

```yaml
# .spectral.yaml
extends: [[spectral:oas, off], skmtc:edge-cases]
```

To run them with the recommended rules of `spectral:oas`:

```yaml
extends: [spectral:oas, skmtc:edge-cases]
```

A ruleset turns each rule on and off, and changes its severity, as for
a rule of `spectral:oas`:

```yaml
extends: [skmtc:edge-cases]
rules:
  skmtc-callbacks: off
  skmtc-keyword-not-read: error
```

The rules read OpenAPI 3.0, 3.1 and 3.2 documents. They give no result
for an OpenAPI 2.0 document. Spectral does not know this ruleset, so a
ruleset file that extends it is for `skmtc lint` only.

## Rulesets that lint refuses

skmtc-lint has the 57 rules of `spectral:oas` and the 43 rules of
`skmtc:edge-cases`. It does not run code from a ruleset. When a ruleset has one of these, `lint` names each one
with its file and line, and exits `2`:

- a rule with a definition of its own
- a ruleset in JavaScript
- `extends` with a package or a URL
- a change to a rule that does not exist

A lint that passes means that every rule the ruleset asks for ran.

## Time limit

`lint` has no time limit for a document. The example rules test each
example against the `pattern` of its schema, and a `pattern` can take
exponential time. Most such patterns get an answer in linear time, but
one with a lookaround or a backreference does not. When you lint
documents that you did not write, set a time limit on the CI step.

## Windows

`lint` gives the same results on Windows, with Windows paths. The
comparison of its output with the output of Spectral runs only on macOS
and Linux.

## Differences from Spectral

- With no ruleset file, Spectral stops. `lint` uses the recommended
  rules.
- Spectral reads stdin when stdin is not a terminal. `lint` reads stdin
  only for the document `-` or with `--stdin-filepath`.
- Notes such as "Glob pattern did not match any files" go to stderr, so
  that stdout holds only the results.
- `lint` writes one format in a run. It does not write the formats
  `junit`, `html`, `teamcity`, `pretty`, `sarif`, `code-climate`,
  `gitlab` and `markdown` yet.
- `lint` does not read the target of a `$ref` to a URL, and a ruleset
  cannot come from a URL.
- `lint` does not check documents for AsyncAPI and Arazzo.
- Where Spectral loses the file of a result, `lint` names the document.
  This occurs for a pointer that leads through another `$ref`.

## See also

- [`generate`](./generate.md) — makes code from the document.
- [OpenAPI edge cases](../openapi-edge-cases.md) — the rules of
  `skmtc:edge-cases`, and what Skmtc does for each one.
