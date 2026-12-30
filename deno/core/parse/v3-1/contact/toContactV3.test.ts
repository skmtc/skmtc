import { fillers } from '@/testing/mod.ts'
import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toContactV3 } from './toContactV3.ts'
import { assertEquals } from '@std/assert/equals'
import { OasContact } from '@/oas/contact/Contact.ts'
import { StackTrail } from '@/context/StackTrail.ts'
Deno.test('toContactV3 - basic contact object', () => {
  const contact: OpenAPIV3.ContactObject = {}
  const stackTrail = new StackTrail(['TEST'])
  const oasContact = toContactV3(contact, stackTrail, mockParseContext)

  assertEquals(oasContact, new OasContact(fillers.OasContact))
})
