/**
 * Writes the three documents of Cake Shop Enhanced from Cake Shop Main and
 * the sites (`sites.ts`). Change a site or Main, then run this.
 *
 * Usage, in `deno/cake-shop`: `deno task build-enhanced`.
 */
import { toEnhancedDocuments } from './toEnhancedDocuments.ts'

for (const [name, text] of Object.entries(await toEnhancedDocuments())) {
  await Deno.writeTextFile(new URL(name, import.meta.url), text)
  console.log(`wrote enhanced/${name}`)
}
