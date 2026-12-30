import { assertEquals } from '@std/assert'
import type { TypeSystemString } from '@/types/TypeSystem.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'

Deno.test('TypeSystemString allows a null enum member only when Nullable is true', () => {
  const nullable: TypeSystemString<true> = {
    type: 'string',
    format: nothing,
    enums: new Present(['active', null]),
    modifiers: { required: true, nullable: true }
  }

  const strict: TypeSystemString<false> = {
    type: 'string',
    format: nothing,
    // @ts-expect-error A string that is not nullable has no `null` member.
    enums: ['active', null],
    modifiers: { required: true, nullable: false }
  }

  // @ts-expect-error `modifiers.nullable` is the same flag as `Nullable`.
  const mismatched: TypeSystemString<false> = { type: 'string', format: nothing, enums: nothing, modifiers: { required: true, nullable: true } }

  assertEquals([nullable.enums, strict.modifiers.nullable, mismatched.enums], [new Present(['active', null]), false, nothing])
})
