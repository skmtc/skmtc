import { assertEquals } from '@std/assert'
import { dirname, fromFileUrl } from '@std/path'

const coreDir = dirname(fromFileUrl(import.meta.url))

type Declaration = { kind?: unknown; def?: { properties?: unknown } }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * `ClassName.property` for each public class property that `deno doc` gives
 * no type for. Such a property has an inferred type that the reference and
 * the recorded API surface do not show (the fillers of the 28 document
 * classes, `static readonly` and `Object.freeze({...})`, were such properties), so a public property must declare its type.
 */
const toUntypedProperties = (document: unknown): string[] => {
  const found = new Set<string>()

  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk)
    if (!isRecord(value)) return

    if (Array.isArray(value.symbols)) {
      for (const symbol of value.symbols) {
        if (!isRecord(symbol) || !Array.isArray(symbol.declarations)) continue
        for (const declaration of symbol.declarations as Declaration[]) {
          if (declaration.kind !== 'class' || !Array.isArray(declaration.def?.properties)) continue
          for (const property of declaration.def.properties) {
            if (!isRecord(property) || property.accessibility === 'private') continue
            if (String(property.name).startsWith('#')) continue
            if (property.tsType == null) found.add(`${symbol.name}.${property.name}`)
          }
        }
      }
    }

    Object.values(value).forEach(walk)
  }

  walk(document)
  return [...found].sort()
}

Deno.test('each public class property of core declares a type that deno doc reports', async () => {
  const denoJson = JSON.parse(await Deno.readTextFile(`${coreDir}/deno.json`))
  const entryPoints = [...new Set(Object.values(denoJson.exports).map(String))]

  const output = await new Deno.Command(Deno.execPath(), {
    args: ['doc', '--json', ...entryPoints],
    cwd: coreDir,
    env: { NO_COLOR: '1' },
    stdout: 'piped',
    stderr: 'piped'
  }).output()
  assertEquals(output.success, true, new TextDecoder().decode(output.stderr))

  const document = JSON.parse(new TextDecoder().decode(output.stdout))

  assertEquals(toUntypedProperties(document), [])
})
