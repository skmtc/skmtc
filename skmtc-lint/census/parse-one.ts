// Parses one document with core, from the source of this checkout, and prints
// its issues as JSON. `check.ts` starts it with the config of `deno/core`.
import * as log from 'jsr:@std/log@^0.224.0'
import { parse as parseYaml } from 'jsr:@std/yaml@^1.0.0'
import { ParseContext } from '../../deno/core/context/ParseContext.ts'
import { StackTrail } from '../../deno/core/context/StackTrail.ts'
import { toV3Document } from '../../deno/convert/mod.ts'

const [path] = Deno.args
const text = await Deno.readTextFile(path)
const raw = /\.ya?ml$/.test(path) ? parseYaml(text) : JSON.parse(text)
const isSwagger = typeof Reflect.get(Object(raw), 'swagger') === 'string'
const document = await toV3Document(raw)
const version = String(Reflect.get(document, 'openapi') ?? '')

const context = new ParseContext({
  input: { type: 'oas', value: document },
  logger: new log.Logger('census', 'ERROR'),
  silent: true
})

const start = performance.now()
context.parse(new StackTrail(['CENSUS']))

console.log(
  JSON.stringify({
    version: isSwagger ? `2.0>${version}` : version,
    milliseconds: Math.round(performance.now() - start),
    issues: context.issues.map(({ level, type, location, message }) => ({ level, type, location, message }))
  })
)
