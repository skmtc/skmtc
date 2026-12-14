/**
 * Writes the three documents of Cake Shop Full from Cake Shop Main and
 * the sites (`sites.ts`). Change a site or Main, then run this.
 *
 * Usage, in `deno/cake-shop`: `deno task build-full`.
 */
import { toFullDocuments } from './toFullDocuments.ts'

for (const [name, text] of Object.entries(await toFullDocuments())) {
  await Deno.writeTextFile(new URL(name, import.meta.url), text)
  console.log(`wrote full/${name}`)
}
