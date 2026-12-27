# @skmtc/format

Formats the code that Skmtc generates, and keeps attribution correct: each
span of a sidecar covers the same code after the format as before it.

The formatters are the usual ones of each language, as WebAssembly. They run
in Deno and in a Cloudflare Worker.

| Language | Formatter | Default line width |
|---|---|---|
| TypeScript, JavaScript | [oxfmt](https://oxc.rs/docs/guide/usage/formatter) | 100 |
| Go | gofmt | none |
| Python | [Ruff](https://docs.astral.sh/ruff/formatter/) | 88 |

A file of another language stays as the generator wrote it.

## With the CLI

List the formatters in `settings.format` of `skmtc.config.json`, each with its
options. `skmtc generate` then writes formatted files:

```json
"format": [
  { "formatter": "oxfmt", "singleQuote": true },
  { "formatter": "gofmt" }
]
```

The [reference](../docs/reference/settings/client-json-schema.md#settingsformat-optional)
has each option.

## With `@skmtc/server`

Give `createServer` a formatter. `POST /artifacts` then returns formatted
files. A request picks its formatters and their options with
`clientSettings.format`. Its options go before those of the server. With an
empty list, the request gets unformatted files. Without the setting, all the
formatters of the server run.

```ts fragment
import { createServer } from '@skmtc/server'
import { localFormatter } from '@skmtc/format/localFormatter'
import { go } from '@skmtc/format/go'
import { typescript } from '@skmtc/format/typescript'

const app = createServer({
  toGeneratorConfigMap,
  formatter: localFormatter([typescript({ singleQuote: true }), go()])
})
```

A language loads when a run first has a file of it. List only the languages
of your generators.

### In a bundle or a Cloudflare Worker

Without a bundler, Deno reads each formatter from its npm cache, so the
process needs read permission. A bundle does not have those files. Give each
language its compiled module:

```ts fragment
import oxfmt from '@wasm-fmt/oxc_fmt/wasm'
import { localFormatter } from '@skmtc/format/localFormatter'
import { typescript } from '@skmtc/format/typescript'

const formatter = localFormatter([typescript({ wasm: oxfmt })])
```

The modules are `@wasm-fmt/oxc_fmt/wasm`, `@wasm-fmt/gofmt/wasm` and
`@wasm-fmt/ruff_fmt/wasm`. Use the versions in the `deno.json` of this
package.

### On another server

To keep the memory of the formatters off the server that generates, run them
on a second one:

```ts fragment
// The server that formats.
import { toFormatHandler } from '@skmtc/format/toFormatHandler'

Deno.serve(toFormatHandler(localFormatter([typescript(), go()])))
```

```ts fragment
// The server that generates.
import { remoteFormatter } from '@skmtc/format/remoteFormatter'

const app = createServer({
  toGeneratorConfigMap,
  formatter: remoteFormatter({ url: 'https://format.example.com' })
})
```

`remoteFormatter` sends only the files and the format config, in batches. The
server that generates moves the attribution itself. The handler has no
authentication: put your own in front of it, and send its header with the
`headers` argument. To call a Cloudflare service binding, give its `fetch` in
the `fetch` argument.

## In your own host

`formatRun` formats the result of a run. It updates the files, their `lines`
and `characters` in the manifest, and the sidecars together.

```ts fragment
import { formatRun } from '@skmtc/format/formatRun'

const { artifacts, manifest, sidecars, warnings } = await formatRun({
  formatter,
  run: { artifacts, manifest, sidecars },
  config: settings.format
})
```

## When a file cannot be formatted

The run does not fail. The file stays as the generator wrote it, and the
result has a warning. The CLI prints the warnings on stderr, and
`POST /artifacts` returns them in `formatWarnings`.

Two limits come from the formatters in use. The other files of the run are not
affected.

- **Go:** gofmt has a small stack. It cannot format a file with a very long or
  deep expression, such as 50 comparisons with `||` between them.
- **TypeScript:** a file with more than 10 parentheses inside each other stays
  unformatted. This version of oxfmt can take minutes on such a file.
