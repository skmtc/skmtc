import { decodeBase64 } from '@std/encoding/base64'

/** The exports of `skmtc-oxfmt/src/wasm.rs`. */
type OxfmtExports = {
  memory: WebAssembly.Memory
  alloc: (length: number) => number
  release: (address: number, length: number) => void
  format: (
    path: number,
    pathLength: number,
    code: number,
    codeLength: number,
    options: number,
    optionsLength: number
  ) => number
}

export type OxfmtArgs = {
  path: string
  content: string
  /** One option on each line, by its name in `.oxfmtrc.json`: `semi=false`. */
  options: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** The build in this package, from text, so that it also loads from JSR and in a bundle. */
export const compileOxfmt = async (): Promise<WebAssembly.Module> => {
  const { gzipped } = await import('../oxfmt/embedded.ts')
  const stream = new Blob([decodeBase64(gzipped)]).stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new WebAssembly.Module(await new Response(stream).arrayBuffer())
}

/** A new instance of oxfmt. Its function throws on text that oxfmt cannot read. */
export const toOxfmt = (module: WebAssembly.Module): (args: OxfmtArgs) => string => {
  // The build has these exports: `oxfmt.test.ts` runs each of them.
  const oxfmt = new WebAssembly.Instance(module).exports as OxfmtExports

  const give = (text: string): [number, number] => {
    const bytes = encoder.encode(text)
    const address = oxfmt.alloc(bytes.length) >>> 0
    new Uint8Array(oxfmt.memory.buffer, address, bytes.length).set(bytes)
    return [address, bytes.length]
  }

  return ({ path, content, options }) => {
    const answer = oxfmt.format(...give(path), ...give(content), ...give(options)) >>> 0
    const view = new DataView(oxfmt.memory.buffer, answer)
    const length = view.getUint32(0, true)
    const isFormatted = view.getUint8(4) === 1
    const text = decoder.decode(new Uint8Array(oxfmt.memory.buffer, answer + 5, length))
    oxfmt.release(answer, length + 5)

    if (!isFormatted) throw new Error(text)
    return text
  }
}
