// Compares the wasm module with `@skmtc/openapi-overlays` (TypeScript): the
// time to get from the text of a document and its overlays to the object
// that generation reads, and whether the two results are equal.
//
// Build the module first:
//   cargo build --release --lib --target wasm32-unknown-unknown
//
// usage: deno run -A --config ../../deno/deno.json bench.ts <document> [...]
const OVERLAYS = ['none', 'fixes', 'sweep']

/** A case that takes longer is stopped and shown as "over". A case that ends with an error is shown as "fails". */
const LIMIT_MS = 120_000

type Measurement = { medianMs: number; firstMs: number; loadMs: number; sum: string }

/** A run that gave no times: it ended with an error, or it was stopped at the limit. */
type NoMeasurement = 'fails' | 'over'

const measure = async (
  implementation: 'ts' | 'wasm',
  documentPath: string,
  overlay: string
): Promise<Measurement | NoMeasurement> => {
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
    // Not shown: a run that fails prints its error, and the table says `fails`.
    stderr: 'null',
    signal: AbortSignal.timeout(LIMIT_MS)
  })

  const { success, signal, stdout } = await command.output()

  if (success) {
    return JSON.parse(new TextDecoder().decode(stdout))
  }

  // The limit ends the process with a signal. Any other end is an error of
  // the run, such as a stack that ran out.
  return signal === null ? 'fails' : 'over'
}

const isMeasurement = (result: Measurement | NoMeasurement): result is Measurement =>
  typeof result !== 'string'

const ms = (result: Measurement | NoMeasurement, pick: (measurement: Measurement) => number): string => {
  if (isMeasurement(result)) {
    return `${pick(result).toFixed(1)} ms`
  }

  return result === 'over' ? `over ${LIMIT_MS / 1000} s` : 'fails'
}

const first = (measurement: Measurement): number => measurement.firstMs + measurement.loadMs
const warm = (measurement: Measurement): number => measurement.medianMs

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

    const faster = !isMeasurement(wasm)
      ? '-'
      : isMeasurement(ts)
        ? `${(first(ts) / first(wasm)).toFixed(1)}x`
        : ts === 'over'
          ? `over ${(LIMIT_MS / first(wasm)).toFixed(0)}x`
          : '-'

    const same = isMeasurement(ts) && isMeasurement(wasm) ? (ts.sum === wasm.sum ? 'yes' : 'no') : '-'

    console.log(
      `| ${name} | ${(size / 1e6).toFixed(1)} MB | ${overlay} | ${ms(ts, first)} | ${ms(wasm, first)} | ${ms(ts, warm)} | ${ms(wasm, warm)} | ${faster} | ${same} |`
    )
  }
}
