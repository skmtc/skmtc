/**
 * Writes `main.3.0.json` and `main.3.2.json` from `main.3.1.json`, the
 * source of Cake Shop Main. Change the API in the source, then run this.
 *
 * Usage, in `deno/cake-shop`: `deno task build-main`.
 */
import { toMainDocuments } from './toMainDocuments.ts'

for (const [name, text] of Object.entries(await toMainDocuments())) {
  await Deno.writeTextFile(new URL(name, import.meta.url), text)
  console.log(`wrote main/${name}`)
}
