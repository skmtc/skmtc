import * as v from 'valibot'
// The linter: a wasm build of `skmtc-lint/` at the root of the repository.
// `lint/README.md` says which build this is. Only `commands/lint.ts` reaches
// this module, through an `import()`, so no other command runs it.
import {
  add,
  add_failed,
  alloc,
  finish,
  free,
  memory,
  set_ruleset,
  start,
  wanted
} from '@/lint/skmtc_lint.wasm'
import { type LintOutcome, lintOutcomeSchema } from '@/lib/lint-types.ts'

/**
 * Copies `text` into the linter's memory. The linter takes the bytes over,
 * so they are not freed here. A view for each write: `memory.buffer` is a new
 * object after the memory grows.
 */
const give = (text: string): [address: number, length: number] => {
  const bytes = new TextEncoder().encode(text)
  // Unsigned: `alloc` answers with an i32, which is negative above 2 GiB.
  const address = alloc(bytes.byteLength) >>> 0

  new Uint8Array(memory.buffer, address, bytes.byteLength).set(bytes)

  return [address, bytes.byteLength]
}

/**
 * The JSON of an answer: a little-endian u32 length and that many bytes.
 * `undefined` for the null pointer. Frees the answer.
 */
const take = (address: number): string | undefined => {
  const at = address >>> 0

  if (at === 0) {
    return undefined
  }

  const length = new DataView(memory.buffer).getUint32(at, true)
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, at + 4, length))

  free(at, length + 4)

  return text
}

/** A file as the linter gets it: its text, or why there is none. */
export type ReadFile = (path: string) => Promise<{ text: string } | { error: string }>

type LintDocumentArgs = {
  /** The absolute path of the document, or '' when no `$ref` to a file is followed. */
  path: string
  text: string
  ruleset: { path: string; text: string } | undefined
  /** Reads a file that a `$ref` or the ruleset's `extends` leads to. */
  readFile: ReadFile
}

/**
 * Lints one document with the files it needs. `undefined` when the linter
 * cannot read the document at all.
 */
export const lintDocument = async ({
  path,
  text,
  ruleset,
  readFile
}: LintDocumentArgs): Promise<LintOutcome | undefined> => {
  if (start(...give(path), ...give(text)) !== 0) {
    return undefined
  }

  if (ruleset !== undefined) {
    set_ruleset(...give(ruleset.path), ...give(ruleset.text))
  }

  // The linter asks for files until it has all of them: a file can lead to more.
  while (true) {
    const paths = v.parse(v.array(v.string()), JSON.parse(take(wanted()) ?? '[]'))

    if (paths.length === 0) {
      break
    }

    for (const wantedPath of paths) {
      const file = await readFile(wantedPath)

      if ('text' in file) {
        add(...give(wantedPath), ...give(file.text))
      } else {
        add_failed(...give(wantedPath), ...give(file.error))
      }
    }
  }

  const answer = take(finish())

  if (answer === undefined) {
    return undefined
  }

  return v.parse(lintOutcomeSchema, JSON.parse(answer))
}
