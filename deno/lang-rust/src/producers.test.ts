import { assertEquals } from '@std/assert'
import { RsAttribute, RsAttributes, RsNameValue } from '@/src/RsAttribute.ts'
import { RsBlock } from '@/src/RsBlock.ts'
import { RsChain } from '@/src/RsChain.ts'
import { RsTerminator } from '@/src/RsDefinition.ts'
import { RsDocComment } from '@/src/RsDocComment.ts'
import { RsEnum, RsTupleVariant, RsUnitVariant } from '@/src/RsEnum.ts'
import { RsFunctionValue, RsParameter } from '@/src/RsFunction.ts'
import { RsGeneric } from '@/src/RsGeneric.ts'
import { RsImpl } from '@/src/RsImpl.ts'
import { RsIndented } from '@/src/RsIndented.ts'
import { RsList } from '@/src/RsList.ts'
import { RsModuleDeclaration } from '@/src/RsModule.ts'
import { RsField, RsStruct } from '@/src/RsStruct.ts'
import { RsUse } from '@/src/RsUse.ts'

Deno.test('RsList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${RsList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${RsList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
  assertEquals(`${RsList.toSequence(['a\n', 'b\n'])}`, 'a\nb\n')
})

Deno.test('RsIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new RsIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('RsBlock renders braces, and {} for no items', () => {
  assertEquals(`${new RsBlock(['a,', undefined, 'b,'])}`, '{\n    a,\n    b,\n}')
  assertEquals(`${new RsBlock([undefined])}`, '{}')
})

Deno.test('RsBlock reads its items when it renders', () => {
  // The trap: a block that copied the array would render `{}`.
  const items: string[] = []
  const block = new RsBlock(items)

  items.push('a,')

  assertEquals(`${block}`, '{\n    a,\n}')
})

Deno.test('RsDocComment renders each line as a doc comment, and nothing for no text', () => {
  assertEquals(
    `${new RsDocComment('A pet.\r\n\r\nIt has an owner. ')}`,
    '/// A pet.\n///\n/// It has an owner.\n'
  )
  assertEquals(`${new RsDocComment(undefined)}`, '')
  assertEquals(`${new RsDocComment('  ')}`, '')
})

Deno.test('RsDocComment starts each line at its first character', () => {
  // The trap: rustdoc reads a line with four spaces as Rust code, and
  // `cargo test` compiles it.
  assertEquals(`${new RsDocComment('Use:\n    GET /pets')}`, '/// Use:\n/// GET /pets\n')
})

Deno.test('RsAttribute renders its arguments, and nothing with none', () => {
  assertEquals(
    `${new RsAttribute({ name: 'derive', arguments: ['Debug', 'Clone'] })}`,
    '#[derive(Debug, Clone)]\n'
  )
  assertEquals(
    `${new RsAttribute({
      name: 'serde',
      arguments: [new RsNameValue({ name: 'rename', value: 'ship"To' }), undefined, 'default']
    })}`,
    '#[serde(rename = "ship\\"To", default)]\n'
  )
  // A field that needs no option has no empty attribute above it.
  assertEquals(`${new RsAttribute({ name: 'serde', arguments: [undefined] })}`, '')
})

Deno.test('RsAttributes renders each attribute on its own line', () => {
  assertEquals(
    `${new RsAttributes([
      new RsAttribute({ name: 'derive', arguments: ['Debug'] }),
      new RsAttribute({ name: 'serde', arguments: [] }),
      new RsAttribute({ name: 'serde', arguments: ['untagged'] })
    ])}`,
    '#[derive(Debug)]\n#[serde(untagged)]\n'
  )
  assertEquals(`${new RsAttributes()}`, '')
})

Deno.test('RsStruct renders its fields with their comments and attributes', () => {
  const struct = new RsStruct([
    new RsField({ name: 'id', type: 'i64' }),
    new RsField({
      name: 'pet_name',
      type: new RsGeneric({ name: 'Option', arguments: ['String'] }),
      description: 'The name of the pet.',
      attributes: [
        new RsAttribute({
          name: 'serde',
          arguments: [new RsNameValue({ name: 'rename', value: 'petName' })]
        })
      ]
    })
  ])

  assertEquals(
    `${struct}`,
    `{
    pub id: i64,
    /// The name of the pet.
    #[serde(rename = "petName")]
    pub pet_name: Option<String>,
}`
  )
  assertEquals(`${new RsStruct([])}`, '{}')
})

Deno.test('RsEnum renders a variant with no value and a variant that holds one', () => {
  const values = new RsEnum([
    new RsUnitVariant({
      name: 'InTransit',
      description: 'On its way.',
      attributes: [
        new RsAttribute({
          name: 'serde',
          arguments: [new RsNameValue({ name: 'rename', value: 'in-transit' })]
        })
      ]
    }),
    new RsTupleVariant({ name: 'Cat', type: new RsGeneric({ name: 'Box', arguments: ['Cat'] }) })
  ])

  assertEquals(
    `${values}`,
    `{
    /// On its way.
    #[serde(rename = "in-transit")]
    InTransit,
    Cat(Box<Cat>),
}`
  )
})

Deno.test('RsGeneric renders a type with its arguments', () => {
  assertEquals(`${new RsGeneric({ name: 'HashMap', arguments: ['String', 'i64'] })}`, 'HashMap<String, i64>')
})

Deno.test('RsUse renders one name bare and more names in braces, sorted', () => {
  assertEquals(`${new RsUse({ path: 'serde', names: ['Serialize'] })}`, 'use serde::Serialize;')
  assertEquals(
    `${new RsUse({ path: 'order', names: ['Order', 'Line'], exported: true })}`,
    'pub use order::{Line, Order};'
  )
})

Deno.test('RsModuleDeclaration names the file only when Rust would not find it', () => {
  assertEquals(`${new RsModuleDeclaration({ name: 'order', fileName: 'order.rs' })}`, 'pub mod order;')
  assertEquals(
    `${new RsModuleDeclaration({ name: 'order', fileName: 'order.generated.rs' })}`,
    '#[path = "order.generated.rs"]\npub mod order;'
  )
})

Deno.test('RsTerminator ends an alias and a constant, and no declaration with a block', () => {
  assertEquals(`${new RsTerminator('type')}`, ';')
  assertEquals(`${new RsTerminator('const')}`, ';')
  assertEquals(`${new RsTerminator('struct')}`, '')
})

Deno.test('RsDocComment reads a producer when it renders', () => {
  const lines = ['A pet.']
  const comment = new RsDocComment({ toString: () => lines.join('\n\n') })

  lines.push('`GET /pets`')

  assertEquals(`${comment}`, '/// A pet.\n///\n/// `GET /pets`\n')
})

Deno.test('RsField has no pub when it is not exported', () => {
  assertEquals(
    `${new RsField({ name: 'client', type: 'ApiClient', exported: false })}`,
    'client: ApiClient,'
  )
})

Deno.test('RsFunctionValue renders the parameters, the result and the body', () => {
  assertEquals(
    `${new RsFunctionValue({
      parameters: ['&self', undefined, new RsParameter({ name: 'pet_id', type: 'i64' })],
      result: new RsGeneric({ name: 'Option', arguments: ['Pet'] }),
      statements: ['self.find(pet_id)']
    })}`,
    `(&self, pet_id: i64) -> Option<Pet> {
    self.find(pet_id)
}`
  )
})

Deno.test('RsFunctionValue has no arrow with no result', () => {
  assertEquals(`${new RsFunctionValue({ parameters: [], statements: [] })}`, '() {}')
})

Deno.test('RsImpl renders its functions with a blank line between, as they are when it renders', () => {
  const items = ['pub fn first() {}']
  const block = new RsImpl({ name: 'PetsApi', items })

  items.push('pub fn second() {}')

  assertEquals(
    `${block}`,
    `impl PetsApi {
    pub fn first() {}

    pub fn second() {}
}`
  )
})

Deno.test('RsChain renders one call on each line, and leaves out an absent one', () => {
  assertEquals(
    `${new RsChain({ receiver: 'self.client', links: ['.request("GET", "/pets")', undefined, '.await'] })}`,
    `self.client
    .request("GET", "/pets")
    .await`
  )
})
