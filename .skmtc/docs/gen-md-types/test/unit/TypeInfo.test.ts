import { assertEquals, assertThrows } from '@std/assert'
import { OasArray } from '@skmtc/core/OasArray'
import { OasBoolean } from '@skmtc/core/OasBoolean'
import { OasInteger } from '@skmtc/core/OasInteger'
import { OasObject } from '@skmtc/core/OasObject'
import { OasString } from '@skmtc/core/OasString'
import { OasUnion } from '@skmtc/core/OasUnion'
import { OasUnknown } from '@skmtc/core/OasUnknown'
import type { OasSchema } from '@skmtc/core/OasSchema'
import { TypeInfo } from '../../src/snippets/TypeInfo.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'
import { Present } from '@skmtc/core/Nothing'

/** An inline schema resolves to itself. */
const inline = <S extends OasSchema>(schema: S) => ({ schema, resolved: schema })

Deno.test('TypeInfo - renders a bare type as inline code', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasObject(OasObject.filler)),
    required: false
  })

  assertEquals(snippet.toString(), '`object`')
})

Deno.test('TypeInfo - appends format and required modifiers in order', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasString({ ...OasString.filler, format: new Present('date-time') })),
    required: true
  })

  assertEquals(snippet.toString(), '`string` date-time required')
})

Deno.test('TypeInfo - renders format, nullable and required in source order', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasString({ ...OasString.filler, format: new Present('email'), nullable: true })),
    required: true
  })

  assertEquals(snippet.toString(), '`string` email nullable required')
})

Deno.test('TypeInfo - composes the enum list after the modifiers', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasString({ ...OasString.filler, enums: new Present(['active', 'inactive']) })),
    required: true
  })

  assertEquals(snippet.toString(), '`string` required (`active`, `inactive`)')
})

Deno.test('TypeInfo - writes each enum value through String(), and no group for an empty enum', () => {
  const context = toGenerateContext()
  const numbers = new OasInteger({ ...OasInteger.filler, enums: new Present([1, 2]) })
  const empty = new OasString({ ...OasString.filler, enums: new Present([]) })

  assertEquals(new TypeInfo({ context, ...inline(numbers), required: undefined }).toString(), '`integer` (`1`, `2`)')
  // The trap: an empty group would write `()` and a second space.
  assertEquals(new TypeInfo({ context, ...inline(empty), required: true }).toString(), '`string` required')
})

Deno.test('TypeInfo - renders an array as the item type with []', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasArray({ ...OasArray.filler, items: new OasString(OasString.filler) })),
    required: false
  })

  assertEquals(snippet.toString(), '`string[]`')
})

Deno.test('TypeInfo - a boolean shows its default, a nullable union its flag, an unknown only its type', () => {
  const context = toGenerateContext()
  const toInfo = (schema: OasSchema, required: boolean) =>
    `${new TypeInfo({ context, ...inline(schema), required })}`

  assertEquals(toInfo(new OasBoolean({ ...OasBoolean.filler, default: new Present(true) }), true), '`boolean` required (default: `true`)')
  assertEquals(
    toInfo(new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)], nullable: true }), false),
    '`union` nullable'
  )
  assertEquals(toInfo(new OasUnknown(OasUnknown.filler), false), '`unknown`')
})

Deno.test('TypeInfo - an array shows its item counts and whether its items are unique', () => {
  const snippet = new TypeInfo({
    context: toGenerateContext(),
    ...inline(new OasArray({ ...OasArray.filler, items: new OasString(OasString.filler), minItems: new Present(1), uniqueItems: true })),
    required: false
  })

  assertEquals(snippet.toString(), '`string[]` (min items: 1, unique items)')
})

Deno.test('TypeInfo - a schema type it has no case for fails and names the type', () => {
  // As if core had added a type after this snippet was written.
  const schema = Object.assign(new OasString(OasString.filler), { type: 'tuple' })

  assertThrows(
    () => new TypeInfo({ context: toGenerateContext(), ...inline(schema), required: true }),
    Error,
    'Unhandled schema type: tuple'
  )
})
