# @skmtc/server

The HTTP host of a Skmtc stack. `createServer` gives a Hono app that runs the
stack's generators on an OpenAPI document. `GET /openapi.json` of the app
describes each route.

```ts fragment
import { createServer } from '@skmtc/server'

const app = createServer({ toGeneratorConfigMap })

Deno.serve(app.fetch)
```

## Format the files

Give `createServer` a `formatter`, and `POST /artifacts` returns formatted
files. The formatter runs in the same process or on another server. See the
[README of `@skmtc/format`](https://github.com/skmtc/skmtc/blob/main/deno/format/README.md).

`runArtifacts` does not format. Call `formatRun` of `@skmtc/format` on its
result.

## Run without HTTP

`runArtifacts` does the run of `POST /artifacts` in your own process. It takes
the document as an object, and gives each file to `onArtifact` when the file
is complete.

```ts fragment
import { runArtifacts } from '@skmtc/server'

const files = new Map<string, string>()

const { manifest } = await runArtifacts({
  toGeneratorConfigMap,
  document,
  onArtifact: (path, content) => {
    files.set(path, content)
  }
})

if (manifest.parseIssues.some(({ type }) => type === 'RUN_FAILED')) {
  files.clear()
}
```

A run can fail after it gave files. The manifest then has a `RUN_FAILED`
issue, and you must drop each file that `onArtifact` got.

Without `onArtifact`, the files are in `artifacts` of the result. The
[reference](https://github.com/skmtc/skmtc/blob/main/deno/docs/reference/cli/deploy.md#run-a-stack-in-your-own-process)
describes each argument and each error.
