import { assertEquals } from '@std/assert'
import { ScalaCaseClass, ScalaField } from '@/src/ScalaCaseClass.ts'
import { ScalaDoc } from '@/src/ScalaDoc.ts'
import { ScalaEnum, ScalaEnumCase } from '@/src/ScalaEnum.ts'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaList } from '@/src/ScalaList.ts'
import { ScalaObject } from '@/src/ScalaObject.ts'
import { ScalaOption } from '@/src/ScalaOption.ts'
import { ScalaGeneric } from '@/src/ScalaGeneric.ts'

Deno.test('ScalaList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${ScalaList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${ScalaList.toParameters(['a', 'b'])}`, 'a,\nb')
  assertEquals(`${ScalaList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${ScalaList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
})

Deno.test('ScalaIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new ScalaIndented('a\n\nb')}`, '  a\n\n  b')
  assertEquals(`${new ScalaIndented('a\nb', { levels: 3 })}`, '      a\n      b')
})

Deno.test('ScalaDoc renders one line, several lines, and nothing for no text', () => {
  assertEquals(`${new ScalaDoc('A pet.')}`, '/** A pet. */\n')
  assertEquals(
    `${new ScalaDoc('A pet.\n\nIt has an owner. ')}`,
    '/** A pet.\n  *\n  * It has an owner.\n  */\n'
  )
  assertEquals(`${new ScalaDoc(undefined)}`, '')
  assertEquals(`${new ScalaDoc('  ')}`, '')
})

Deno.test('ScalaDoc keeps the text from the end of the comment and from a comment of its own', () => {
  // The trap: a comment of Scala can hold another one, so `/*` opens one that nothing closes.
  assertEquals(`${new ScalaDoc('Use */ or /* here.')}`, '/** Use *&#47; or &#47;* here. */\n')
})

Deno.test('ScalaOption wraps a type whose value can be absent', () => {
  assertEquals(`${new ScalaOption({ type: 'String', optional: true })}`, 'Option[String]')
  assertEquals(`${new ScalaOption({ type: 'String', optional: false })}`, 'String')
})

Deno.test('ScalaGeneric renders a type with its type arguments', () => {
  assertEquals(`${new ScalaGeneric({ name: 'List', arguments: ['Pet'] })}`, 'List[Pet]')
  assertEquals(
    `${new ScalaGeneric({ name: 'Map', arguments: ['String', undefined, 'Json'] })}`,
    'Map[String, Json]'
  )
})

Deno.test('ScalaCaseClass renders a field on each line, with its comment and its default', () => {
  const fields = new ScalaCaseClass([
    new ScalaField({ name: 'id', type: 'Long', description: 'The id.' }),
    undefined,
    new ScalaField({ name: 'tag', type: 'Option[String]', defaultValue: 'None' }),
    new ScalaField({ name: 'count', type: 'Int', defaultValue: 0 })
  ])

  assertEquals(
    `${fields}`,
    `(
  /** The id. */
  id: Long,
  tag: Option[String] = None,
  count: Int = 0
)`
  )
})

Deno.test('ScalaEnum renders its parameters and a case on each line', () => {
  const value = new ScalaEnum({
    parameters: ['val value: String'],
    cases: [
      new ScalaEnumCase({ name: 'Available', parent: 'PetStatus', arguments: ['"available"'] }),
      new ScalaEnumCase({ name: 'Sold', parent: 'PetStatus', arguments: ['"sold"'] })
    ]
  })

  assertEquals(
    `${value}`,
    `(val value: String):
  case Available extends PetStatus("available")
  case Sold extends PetStatus("sold")`
  )
})

Deno.test('ScalaObject renders its members one level deeper, with a blank line between', () => {
  const companion = new ScalaObject({
    name: 'Pet',
    members: ['given Encoder[Pet] = ???', undefined, 'given Decoder[Pet] =\n  ???']
  })

  assertEquals(
    `${companion}`,
    `object Pet:
  given Encoder[Pet] = ???

  given Decoder[Pet] =
    ???`
  )
})
