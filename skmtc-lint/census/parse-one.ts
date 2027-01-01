// Parses one document with core, from the source of this checkout, and prints
// its issues as JSON. `run.ts` starts it with the config of `deno/core`.
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '../../deno/core/context/ParseContext.ts'
import { StackTrail } from '../../deno/core/context/StackTrail.ts'
import { toV3Document } from '../../deno/convert/mod.ts'

const [path] = Deno.args
const raw = JSON.parse(await Deno.readTextFile(path))
const isSwagger = typeof raw.swagger === 'string'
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
