# Skmtc OpenAPI Lint

Shows problems in OpenAPI 2.0 to 3.2 documents, in JSON and YAML, as you type.

It has the rules of [Spectral](https://github.com/stoplightio/spectral) for
OpenAPI and gives the results that Spectral gives. Most problems link to the
documentation of their rule.

Open an OpenAPI document and look in the Problems panel. Other JSON and YAML
files are left alone.

## Documents in several files

`$ref`s to other files are followed, and problems are shown in the file they
are in. Edits in any of the files are followed too, saved or not.

To see the problems of a file that is a part of a document, open the document.
After that, the file keeps its problems for as long as it is open.

## Rulesets

A Spectral ruleset can turn rules on and off and change their severities, for
all documents or with `overrides`. It can extend other local rulesets. The
nearest `.spectral.yaml`, `.spectral.yml` or `.spectral.json` is used, from the
document's folder up to the workspace folder.

These are not supported, and the ruleset says so where they are:

- rules with a definition of their own
- rulesets from packages and URLs, and those in JavaScript

## Settings

| Setting | Default | |
|---|---|---|
| `skmtc.lint.enabled` | `true` | Show problems in OpenAPI documents. |
| `skmtc.lint.minimumSeverity` | `hint` | The least severe problems to show. |
| `skmtc.lint.run` | `onType` | Set it to `onSave` to lint when a file is opened or saved. |
| `skmtc.lint.files` | all | Globs for the documents to lint. One that starts with `!` leaves documents out. |
| `skmtc.lint.languages` | `json`, `jsonc`, `yaml` | Languages of the documents to lint. |
| `skmtc.lint.ruleset` | the nearest | The ruleset to lint with. |

## Licenses

The linter is in part a translation of Spectral, by Stoplight, and of the
projects it is built with. `dist/THIRD_PARTY_NOTICES.md` in the extension has
their copyright notices and licenses.

## Limits

- `$ref`s to URLs are not followed.
- Linting a document stops after 20 seconds, and the document says so.
