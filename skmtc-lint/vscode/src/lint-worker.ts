/**
 * Lints documents in a worker thread, one at a time.
 *
 * Each one gets a fresh wasm instance: linear memory never shrinks, so a
 * shared one would keep what the largest document needed. The worker asks for
 * the files a document refers to until it has them all.
 */
import { readFileSync } from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import invariant from 'tiny-invariant'
import { match } from 'ts-pattern'
import { z } from 'zod'
import { lintedSchema, requestSchema, type LintOutcome, type LintResponse, type LoadedFile, type SourceFile } from '@/protocol'

const isFunction = (value: unknown) => typeof value === 'function'

/** Takes two texts: their addresses and lengths. */
type TakeTwo<Result> = (first: number, firstLength: number, second: number, secondLength: number) => Result

const exportsSchema = z.object({
  memory: z.instanceof(WebAssembly.Memory),
  alloc: z.custom<(length: number) => number>(isFunction),
  free: z.custom<(address: number, length: number) => void>(isFunction),
  start: z.custom<TakeTwo<number>>(isFunction),
  set_ruleset: z.custom<TakeTwo<void>>(isFunction),
  wanted: z.custom<() => number>(isFunction),
  add: z.custom<TakeTwo<void>>(isFunction),
  add_failed: z.custom<TakeTwo<void>>(isFunction),
  finish: z.custom<() => number>(isFunction)
})

const { wasmPath } = z.object({ wasmPath: z.string() }).parse(workerData)
const wasm = new WebAssembly.Module(readFileSync(wasmPath))

const wantedSchema = z.array(z.string())

/** A document and the files it needs, in a wasm instance of its own. */
class Session {
  private readonly wasm = exportsSchema.parse(new WebAssembly.Instance(wasm).exports)

  /** Whether the document can be read. */
  start({ path, text }: SourceFile): boolean {
    return this.wasm.start(...this.give(path), ...this.give(text)) === 0
  }

  setRuleset({ path, text }: SourceFile): void {
    this.wasm.set_ruleset(...this.give(path), ...this.give(text))
  }

  add(file: LoadedFile): void {
    if ('text' in file) this.wasm.add(...this.give(file.path), ...this.give(file.text))
    else this.wasm.add_failed(...this.give(file.path), ...this.give(file.error))
  }

  wanted(): string[] {
    return wantedSchema.parse(this.take(this.wasm.wanted()))
  }

  finish(): LintOutcome {
    return { kind: 'results', ...lintedSchema.parse(this.take(this.wasm.finish())) }
  }

  /** Writes a text into the instance. */
  private give(text: string): [address: number, length: number] {
    const bytes = new TextEncoder().encode(text)
    const address = this.wasm.alloc(bytes.length) >>> 0
    new Uint8Array(this.wasm.memory.buffer, address, bytes.length).set(bytes)
    return [address, bytes.length]
  }

  /** Reads JSON out of the instance. */
  private take(address: number): unknown {
    const start = address >>> 0
    const length = new DataView(this.wasm.memory.buffer).getUint32(start, true)
    const json = new TextDecoder().decode(new Uint8Array(this.wasm.memory.buffer, start + 4, length))
    this.wasm.free(start, length + 4)
    return JSON.parse(json)
  }
}

invariant(parentPort, 'This module runs in a worker thread.')
const port = parentPort

const answer = (response: LintResponse): void => port.postMessage(response)

type Linting = { id: number; session: Session }

/** The document being linted, when there is one. */
const linting: { current?: Linting } = {}

/** Asks for files, or lints when there are none to ask for. */
const goOn = ({ id, session }: Linting): LintResponse => {
  const paths = session.wanted()
  if (paths.length > 0) return { kind: 'wanted', id, paths }
  linting.current = undefined
  return { kind: 'done', id, outcome: session.finish() }
}

const respond = (message: unknown): LintResponse | undefined =>
  match(requestSchema.parse(message))
    .with({ kind: 'lint' }, ({ id, document, ruleset }) => {
      linting.current = { id, session: new Session() }
      if (!linting.current.session.start(document)) return { kind: 'done' as const, id, outcome: { kind: 'refused' as const } }
      if (ruleset) linting.current.session.setRuleset(ruleset)
      return goOn(linting.current)
    })
    .with({ kind: 'files' }, ({ id, files }) => {
      if (linting.current?.id !== id) return undefined
      const { session } = linting.current
      files.forEach((file) => session.add(file))
      return goOn(linting.current)
    })
    .exhaustive()

port.on('message', (message: unknown) => {
  try {
    const response = respond(message)
    if (response) answer(response)
  } catch (error) {
    // A trap in the wasm module throws, and leaves the worker usable.
    const { id } = z.object({ id: z.number() }).parse(message)
    answer({ kind: 'done', id, outcome: { kind: 'crashed', reason: String(error) } })
  }
})
