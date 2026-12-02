// Compares the wasm module with `@skmtc/openapi-overlays` (TypeScript): the
// time to get from the text of a document and its overlays to the object
// that generation reads, and whether the two results are equal.
//
// Build the module first:
//   cargo build --release --lib --target wasm32-unknown-unknown
//
// usage: deno run -A --config ../../deno/deno.json bench.ts <document> [...]
const OVERLAYS = ['none', 'fixes', 'sweep']

/** A case that takes longer is stopped and shown as "over". */
const LIMIT_MS = 120_000

type Measurement = { medianMs: number; firstMs: number; loadMs: number; sum: string }

const measure = async (
  implementation: 'ts' | 'wasm',
  documentPath: string,
  overlay: string
): Promise<Measurement | undefined> => {
  const command = new Deno.Command(Deno.execPath(), {
    args: [
      'run',
      '-A',
      '--config',
      new URL('../../deno/deno.json', import.meta.url).pathname,
      new URL('./bench-one.ts', import.meta.url).pathname,
      implementation,
      documentPath,
      new URL(`./overlays/${overlay}.yaml`, import.meta.url).pathname
    ],
    stdout: 'piped',
    stderr: 'inherit',
    signal: AbortSignal.timeout(LIMIT_MS)
  })

  const { success, stdout } = await command.output()

  return success ? JSON.parse(new TextDecoder().decode(stdout)) : undefined
}

const ms = (value: number | undefined): string =>
  value === undefined ? `over ${LIMIT_MS / 1000} s` : `${value.toFixed(1)} ms`

// "First" is the first run in a new process, which is what one run of the
// CLI pays. "Warm" is the median of 5 runs in that process.
console.log(
  '| Document | Size | Overlay | TypeScript first | wasm first | TypeScript warm | wasm warm | Faster (first) | Same result |'
)
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')

for (const documentPath of Deno.args) {
  const { size } = await Deno.stat(documentPath)
  const name = documentPath.split('/').at(-1)

  for (const overlay of OVERLAYS) {
    const ts = await measure('ts', documentPath, overlay)
    const wasm = await measure('wasm', documentPath, overlay)

    const faster =
      wasm === undefined
        ? '-'
        : ts === undefined
          ? `over ${(LIMIT_MS / (wasm.firstMs + wasm.loadMs)).toFixed(0)}x`
          : `${(ts.firstMs / (wasm.firstMs + wasm.loadMs)).toFixed(1)}x`

    const same = ts === undefined || wasm === undefined ? '-' : ts.sum === wasm.sum ? 'yes' : 'no'

    console.log(
      `| ${name} | ${(size / 1e6).toFixed(1)} MB | ${overlay} | ${ms(ts?.firstMs)} | ${ms(wasm && wasm.firstMs + wasm.loadMs)} | ${ms(ts?.medianMs)} | ${ms(wasm?.medianMs)} | ${faster} | ${same} |`
    )
  }
}
