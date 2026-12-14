/**
 * Writes the three documents of Cake Shop Names from the forms of
 * `forms.ts`. Change a form there, then run this.
 *
 * Usage, in `deno/cake-shop`: `deno task build-names`.
 */
import { toNamesDocuments } from './toNamesDocuments.ts'

for (const [name, text] of Object.entries(toNamesDocuments())) {
  await Deno.writeTextFile(new URL(name, import.meta.url), text)
  console.log(`wrote names/${name}`)
}
