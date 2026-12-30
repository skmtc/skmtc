import { type Nothing, nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { ScalaCaseClass } from '@/src/ScalaCaseClass.ts'
import { ScalaDoc, ScalaDocText } from '@/src/ScalaDoc.ts'
import { ScalaEnum, ScalaEnumCase } from '@/src/ScalaEnum.ts'
import { ScalaIndented } from '@/src/ScalaIndented.ts'
import { ScalaObject } from '@/src/ScalaObject.ts'
import { ScalaOption } from '@/src/ScalaOption.ts'
import { ScalaGeneric } from '@/src/ScalaGeneric.ts'
import { ScalaChain } from '@/src/ScalaChain.ts'
import { ScalaClass } from '@/src/ScalaClass.ts'
import { ScalaMembers } from '@/src/ScalaMembers.ts'
import { ScalaMethod } from '@/src/ScalaMethod.ts'
import { ScalaParameter } from '@/src/ScalaParameter.ts'
import { ScalaQualified } from '@/src/ScalaQualified.ts'
import { ScalaTrait } from '@/src/ScalaTrait.ts'
import { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'
import { createClass, createDef, createTrait } from '@/src/createIdentifier.ts'

Deno.test('ScalaIndented puts two spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new ScalaIndented('a\n\nb')}`, '  a\n\n  b')
  assertEquals(`${new ScalaIndented('a\nb', { levels: 3 })}`, '      a\n      b')
})

Deno.test('ScalaDoc renders one line, several lines, and nothing for no text', () => {
  assertEquals(`${new ScalaDoc(new Present('A pet.'))}`, '/** A pet. */\n')
  assertEquals(
    `${new ScalaDoc(new Present('A pet.  \n\nIt has an owner. '))}`,
    '/** A pet.\n  *\n  * It has an owner.\n  */\n',
  )
  assertEquals(`${new ScalaDoc(nothing)}`, '')
  assertEquals(`${new ScalaDoc(new Present('  '))}`, '')
})

Deno.test('ScalaDocText writes a field as a @param line, and leaves out one with no description', () => {
  const text = new ScalaDocText({
    description: new Present('A pet.'),
    params: [
      { name: 'id', description: new Present('The id.\nIt never changes.') },
      { name: 'tag', description: nothing },
      { name: '`type`', description: new Present('The kind.') },
    ],
  })

  assertEquals(
    `${new ScalaDoc(new Present(text))}`,
    `/** A pet.
  *
  * @param id
  *   The id.
  *   It never changes.
  * @param \`type\`
  *   The kind.
  */
`,
  )
  // With no description of the declaration, the comment starts with the first field.
  const fieldsOnly = new ScalaDocText({
    description: nothing,
    params: [{ name: 'id', description: new Present('The id.') }],
  })

  assertEquals(
    `${new ScalaDoc(new Present(fieldsOnly))}`,
    '/** @param id\n  *   The id.\n  */\n',
  )
})

Deno.test('ScalaDoc keeps the text from the end of the comment and from a comment of its own', () => {
  // The trap: a comment of Scala can hold another one, so `/*` opens one that nothing closes.
  assertEquals(
    `${new ScalaDoc(new Present('Use */ or /* here.'))}`,
    '/** Use *&#47; or &#47;* here. */\n',
  )
})

Deno.test('ScalaQualified writes a member of an object as code outside the object does', () => {
  const shipTo = new ScalaQualified({ qualifier: 'Order', name: 'ShipTo' })

  assertEquals(
    `${new ScalaQualified({ qualifier: shipTo, name: 'Country' })}`,
    'Order.ShipTo.Country',
  )
})

Deno.test('ScalaOption wraps a type whose value can be absent', () => {
  assertEquals(`${new ScalaOption({ type: 'String', optional: true })}`, 'Option[String]')
  assertEquals(`${new ScalaOption({ type: 'String', optional: false })}`, 'String')
})

Deno.test('ScalaGeneric renders a type with its type arguments', () => {
  assertEquals(`${new ScalaGeneric({ name: 'List', arguments: ['Pet'] })}`, 'List[Pet]')
  assertEquals(
    `${new ScalaGeneric({ name: 'Map', arguments: ['String', nothing, 'Json'] })}`,
    'Map[String, Json]',
  )
})

Deno.test('ScalaCaseClass renders a field on each line, and None for one that can be absent', () => {
  const fields = new ScalaCaseClass([
    new ScalaParameter({ name: 'id', type: 'Long', defaultValue: nothing }),
    nothing,
    new ScalaParameter({ name: 'tag', type: 'Option[String]', required: false, defaultValue: nothing }),
  ])

  assertEquals(
    `${fields}`,
    `(
  id: Long,
  tag: Option[String] = None
)`,
  )
})

Deno.test('ScalaParameter writes the default that it is given, and None for no value', () => {
  assertEquals(
    `${new ScalaParameter({ name: 'kind', type: 'Kind', defaultValue: new Present('Kind.Cat') })}`,
    'kind: Kind = Kind.Cat',
  )
  assertEquals(
    `${new ScalaParameter({ name: 'tag', type: 'Option[String]', required: false, defaultValue: nothing })}`,
    'tag: Option[String] = None',
  )
  // A falsy default is a value.
  assertEquals(
    `${new ScalaParameter({ name: 'count', type: 'Int', defaultValue: new Present(0) })}`,
    'count: Int = 0',
  )
})

Deno.test('ScalaParameter keeps the typed name and the default as two named parts', () => {
  const limit = new ScalaParameter({ name: 'limit', type: 'Option[Long]', required: false, defaultValue: nothing })
  const petId = new ScalaParameter({ name: 'petId', type: 'Long', defaultValue: nothing })

  assertEquals(`${limit.typedName}`, 'limit: Option[Long]')
  assertEquals(`${limit.default}`, ' = None')
  assertEquals(`${petId.typedName}`, 'petId: Long')
  assertEquals(`${petId.default}`, '')
})

Deno.test('ScalaParameter writes val before a member of a class', () => {
  assertEquals(
    `${new ScalaParameter({ name: 'value', type: 'String', member: true, defaultValue: nothing })}`,
    'val value: String',
  )
})

Deno.test('ScalaEnum renders its parameters and a case on each line', () => {
  const value = new ScalaEnum({
    parameters: ['val value: String'],
    cases: [
      new ScalaEnumCase({ name: 'Available', parent: 'PetStatus', arguments: ['"available"'] }),
      new ScalaEnumCase({ name: 'Sold', parent: 'PetStatus', arguments: ['"sold"'] }),
    ],
  })

  assertEquals(
    `${value}`,
    `(val value: String):
  case Available extends PetStatus("available")
  case Sold extends PetStatus("sold")`,
  )
})

Deno.test('ScalaObject renders its members one level deeper, with a blank line between', () => {
  const companion = new ScalaObject({
    name: 'Pet',
    members: ['given Encoder[Pet] = ???', nothing, 'given Decoder[Pet] =\n  ???'],
  })

  assertEquals(
    `${companion}`,
    `object Pet:
  given Encoder[Pet] = ???

  given Decoder[Pet] =
    ???`,
  )
})

Deno.test('ScalaMembers reads a list that grew after its constructor', () => {
  const list: (string | Nothing)[] = ['def a = 1']
  const members = new ScalaMembers(list)

  list.push(nothing, 'def b =\n  2')

  assertEquals(`${members}`, '  def a = 1\n\n  def b =\n    2')
})

Deno.test('ScalaClass renders its parameters, and then each member one level deeper', () => {
  const members = ['def a = 1']
  const value = new ScalaClass({ parameters: ['client: Client', nothing], members })

  members.push('def b = 2')

  assertEquals(
    `${createClass('PetsService')}${value}`,
    `final class PetsService(client: Client):

  def a = 1

  def b = 2`,
  )
})

Deno.test('ScalaTrait renders its self type before its members', () => {
  const value = new ScalaTrait({
    selfType: new Present('Client'),
    members: ['lazy val pets = PetsService(this)'],
  })

  assertEquals(
    `${createTrait('Services')}${value}`,
    `trait Services:
  this: Client =>

  lazy val pets = PetsService(this)`,
  )
})

Deno.test('ScalaTrait with no self type renders its members only', () => {
  assertEquals(
    `${createTrait('Named')}${new ScalaTrait({ selfType: nothing, members: ['def name: String'] })}`,
    'trait Named:\n  def name: String',
  )
})

Deno.test('ScalaTrait keeps the self type and the members as two named parts', () => {
  const services = new ScalaTrait({
    selfType: new Present('Client'),
    members: ['lazy val pets = PetsService(this)'],
  })
  const named = new ScalaTrait({ selfType: nothing, members: ['def name: String'] })

  assertEquals(`${services.selfType}`, '  this: Client =>\n\n')
  assertEquals(`${named.selfType}`, '')
  assertEquals(`${services.members}`, '  lazy val pets = PetsService(this)')
})

Deno.test('ScalaMethod renders a parameter on each line, the result and the body', () => {
  const value = new ScalaMethod({
    parameters: [
      new ScalaParameter({ name: 'petId', type: 'Long', defaultValue: nothing }),
      nothing,
      new ScalaParameter({ name: 'limit', type: 'Option[Long]', required: false, defaultValue: nothing }),
    ],
    result: 'Pet',
    body: 'client\n  .get(petId)',
  })

  assertEquals(
    `${createDef('getPet')}${value}`,
    `def getPet(
  petId: Long,
  limit: Option[Long] = None
): Pet =
  client
    .get(petId)`,
  )
})

Deno.test('ScalaMethod renders empty parentheses for no parameters', () => {
  assertEquals(
    `${new ScalaMethod({ parameters: [], result: 'Unit', body: '()' })}`,
    '(): Unit =\n  ()',
  )
})

Deno.test('ScalaChain renders each call on a line of its own, one level deeper', () => {
  const chain = new ScalaChain({
    receiver: 'client',
    calls: ['.get("/pets")', nothing, '.as[Pet]'],
  })

  assertEquals(`${chain}`, 'client\n  .get("/pets")\n  .as[Pet]')
})

Deno.test('an identifier that is not exported is private', () => {
  assertEquals(
    `${new ScalaIdentifier({ name: 'send', type: 'def', exported: false })}`,
    'private def send',
  )
})
