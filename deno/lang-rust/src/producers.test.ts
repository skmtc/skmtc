import { nothing, Present } from '@skmtc/core/Nothing'
import { assertEquals } from '@std/assert'
import { RsAttribute, RsAttributes, RsNameValue } from '@/src/RsAttribute.ts'
import { RsBlock } from '@/src/RsBlock.ts'
import { RsAwait, RsChain } from '@/src/RsChain.ts'
import { RsTerminator } from '@/src/RsDefinition.ts'
import { RsDerive } from '@/src/RsDerive.ts'
import { RsDocComment } from '@/src/RsDocComment.ts'
import { RsEnum, RsTupleVariant, RsUnitVariant } from '@/src/RsEnum.ts'
import { RsFunctionValue, RsParameter, RsReceiver } from '@/src/RsFunction.ts'
import { RsGeneric } from '@/src/RsGeneric.ts'
import { RsIndented } from '@/src/RsIndented.ts'
import { RsModuleDeclaration } from '@/src/RsModule.ts'
import { RsStringLiteral } from '@/src/RsStringLiteral.ts'
import { RsField, RsStruct } from '@/src/RsStruct.ts'
import { RsImplementations, RsTraitImpl } from '@/src/RsTraitImpl.ts'
import { RsBox, RsOption, RsUnit, RsVec } from '@/src/RsType.ts'
import { RsUse } from '@/src/RsUse.ts'

Deno.test('RsIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new RsIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('RsBlock renders braces, and {} for no items', () => {
  assertEquals(`${new RsBlock(['a,', nothing, 'b,'])}`, '{\n    a,\n    b,\n}')
  assertEquals(`${new RsBlock([nothing])}`, '{}')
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
    `${new RsDocComment(new Present('A pet.\r\n\r\nIt has an owner. '))}`,
    '/// A pet.\n///\n/// It has an owner.\n'
  )
  assertEquals(`${new RsDocComment(nothing)}`, '')
  assertEquals(`${new RsDocComment(new Present('  '))}`, '')
})

Deno.test('RsDocComment starts each line at its first character', () => {
  // The trap: rustdoc reads a line with four spaces as Rust code, and
  // `cargo test` compiles it.
  assertEquals(`${new RsDocComment(new Present('Use:\n    GET /pets'))}`, '/// Use:\n/// GET /pets\n')
})

Deno.test('RsDocComment gives a code fence with no language the language `text`', () => {
  // The trap: rustdoc reads a fence with no language as Rust, and
  // `cargo test` compiles it as a doc test.
  assertEquals(
    `${new RsDocComment(new Present('A body. Example:\n```\n{"name": "rex"}\n```'))}`,
    '/// A body. Example:\n/// ```text\n/// {"name": "rex"}\n/// ```\n'
  )
  // A fence that names its language stays as it is, and so does the fence that closes it.
  assertEquals(
    `${new RsDocComment(new Present('```json\n{}\n```\n\n~~~\nGET /pets\n~~~'))}`,
    '/// ```json\n/// {}\n/// ```\n///\n/// ~~~text\n/// GET /pets\n/// ~~~\n'
  )
})

Deno.test('RsDocComment gives a Rust code block of a description the language `text`', () => {
  // The trap: Rust in a description is for another crate. rustdoc compiles a
  // block as a doc test when one word of its info string is `rust` or an
  // attribute of a doc test, and it ignores the other words.
  assertEquals(
    `${new RsDocComment(new Present('```rust\nlet x = sdk::Item::default();\n```'))}`,
    '/// ```text\n/// let x = sdk::Item::default();\n/// ```\n'
  )
  assertEquals(`${new RsDocComment(new Present('```no_run\nx\n```'))}`, '/// ```text\n/// x\n/// ```\n')
  assertEquals(`${new RsDocComment(new Present('```rust,should_panic\nx\n```'))}`, '/// ```text\n/// x\n/// ```\n')
  assertEquals(`${new RsDocComment(new Present('~~~ edition2021\nx\n~~~'))}`, '/// ~~~text\n/// x\n/// ~~~\n')
  assertEquals(`${new RsDocComment(new Present('```rust,json\n{}\n```'))}`, '/// ```text\n/// {}\n/// ```\n')
  assertEquals(`${new RsDocComment(new Present('```no_run,json\n{}\n```'))}`, '/// ```text\n/// {}\n/// ```\n')
  assertEquals(`${new RsDocComment(new Present('```json rust\n{}\n```'))}`, '/// ```text\n/// {}\n/// ```\n')
  // An info string with no rustdoc word stays as it is: rustdoc does not compile it.
  assertEquals(`${new RsDocComment(new Present('```json\n{}\n```'))}`, '/// ```json\n/// {}\n/// ```\n')
  assertEquals(`${new RsDocComment(new Present('```Rust\nx\n```'))}`, '/// ```Rust\n/// x\n/// ```\n')
})

Deno.test('RsDocComment keeps a fence inside a longer fence as text of the block', () => {
  assertEquals(
    `${new RsDocComment(new Present('````markdown\n```\nx\n```\n````'))}`,
    '/// ````markdown\n/// ```\n/// x\n/// ```\n/// ````\n'
  )
})

Deno.test('RsStringLiteral writes its text as a Rust string when it renders', () => {
  assertEquals(`${new RsStringLiteral('a "b"')}`, String.raw`"a \"b\""`)
  // The text can be a producer: the message of an error.
  assertEquals(`${new RsStringLiteral({ toString: () => 'kind is "x"' })}`, String.raw`"kind is \"x\""`)
})

Deno.test('RsAttribute renders its arguments, and nothing with none', () => {
  assertEquals(
    `${new RsAttribute({ name: 'derive', arguments: ['Debug', 'Clone'] })}`,
    '#[derive(Debug, Clone)]\n'
  )
  assertEquals(
    `${new RsAttribute({
      name: 'serde',
      arguments: [new RsNameValue({ name: 'rename', value: 'ship"To' }), nothing, 'default']
    })}`,
    '#[serde(rename = "ship\\"To", default)]\n'
  )
  // A field that needs no option has no empty attribute above it.
  assertEquals(`${new RsAttribute({ name: 'serde', arguments: [nothing] })}`, '')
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
    new RsField({ name: 'id', type: 'i64', description: nothing }),
    new RsField({
      name: 'pet_name',
      type: new RsGeneric({ name: 'Option', arguments: ['String'] }),
      description: new Present('The name of the pet.'),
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
      description: new Present('On its way.'),
      attributes: [
        new RsAttribute({
          name: 'serde',
          arguments: [new RsNameValue({ name: 'rename', value: 'in-transit' })]
        })
      ]
    }),
    new RsTupleVariant({
      name: 'Cat',
      type: new RsGeneric({ name: 'Box', arguments: ['Cat'] }),
      description: nothing
    })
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
  const comment = new RsDocComment(new Present({ toString: () => lines.join('\n\n') }))

  lines.push('`GET /pets`')

  assertEquals(`${comment}`, '/// A pet.\n///\n/// `GET /pets`\n')
})

Deno.test('RsField has no pub when it is not exported', () => {
  assertEquals(
    `${new RsField({ name: 'client', type: 'ApiClient', description: nothing, exported: false })}`,
    'client: ApiClient,'
  )
})

Deno.test('RsFunctionValue renders the parameters, the result and the body', () => {
  assertEquals(
    `${new RsFunctionValue({
      parameters: ['&self', nothing, new RsParameter({ name: 'pet_id', type: 'i64' })],
      result: new Present(new RsGeneric({ name: 'Option', arguments: ['Pet'] })),
      statements: ['self.find(pet_id)']
    })}`,
    `(&self, pet_id: i64) -> Option<Pet> {
    self.find(pet_id)
}`
  )
})

Deno.test('RsFunctionValue has no arrow with no result', () => {
  assertEquals(`${new RsFunctionValue({ parameters: [], result: nothing, statements: [] })}`, '() {}')
})

Deno.test('RsChain renders one call on each line, and leaves out an absent one', () => {
  assertEquals(
    `${new RsChain({ receiver: 'self.client', links: ['.request("GET", "/pets")', nothing, '.await'] })}`,
    `self.client
    .request("GET", "/pets")
    .await`
  )
})

Deno.test('RsOption wraps a type that can be absent or null, and no other', () => {
  assertEquals(`${new RsOption({ type: 'String', modifiers: { required: true, nullable: false } })}`, 'String')
  assertEquals(`${new RsOption({ type: 'String', modifiers: { required: false, nullable: false } })}`, 'Option<String>')
  // The trap: a required value that is nullable is an Option too, and only once.
  assertEquals(
    `${new RsOption({ type: 'String', modifiers: { required: true, nullable: true } })}`,
    'Option<String>'
  )
  assertEquals(
    `${new RsOption({ type: 'String', modifiers: { required: false, nullable: true } })}`,
    'Option<String>'
  )
})

Deno.test('RsVec, RsBox and RsUnit render the types of the standard library', () => {
  assertEquals(`${new RsVec(new RsBox('Node'))}`, 'Vec<Box<Node>>')
  assertEquals(`${new RsUnit()}`, '()')
})

Deno.test('RsDerive renders its traits on a line of its own', () => {
  assertEquals(`${new RsDerive(['Debug', 'Clone'])}`, '#[derive(Debug, Clone)]\n')
})

Deno.test('RsImplementations writes the name of the type into each trait block', () => {
  const implementations = new RsImplementations({
    name: 'Pet',
    implementations: [
      new RsTraitImpl({ generics: ["'de"], trait: "Deserialize<'de>", body: new RsBlock(['todo!()']) }),
      new RsTraitImpl({ trait: 'Default', body: new RsBlock([]) })
    ]
  })

  assertEquals(
    `pub enum Pet {}${implementations}`,
    `pub enum Pet {}

impl<'de> Deserialize<'de> for Pet {
    todo!()
}

impl Default for Pet {}`
  )
})

Deno.test('RsReceiver and RsAwait render the two fixed parts of a method', () => {
  assertEquals(`${new RsReceiver()}`, '&self')
  assertEquals(`${new RsAwait()}`, '.await')
})
