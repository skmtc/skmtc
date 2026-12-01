// Bundles the extension and its worker, and copies the wasm module and the
// third-party notices next to them. `pnpm build:wasm` makes the module.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = fileURLToPath(new URL('..', import.meta.url))
const wasm = `${here}../target/wasm32-unknown-unknown/release/skmtc_lint.wasm`
if (!existsSync(wasm)) throw new Error(`${wasm} is missing. Run \`pnpm build:wasm\` first.`)

mkdirSync(`${here}dist`, { recursive: true })
copyFileSync(wasm, `${here}dist/skmtc_lint.wasm`)
copyFileSync(`${here}../THIRD_PARTY_NOTICES.md`, `${here}dist/THIRD_PARTY_NOTICES.md`)

await build({
  absWorkingDir: here,
  entryPoints: ['src/extension.ts', 'src/lint-worker.ts'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  minify: true,
  sourcemap: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  external: ['vscode']
})
