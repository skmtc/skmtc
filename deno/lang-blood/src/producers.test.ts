import { assertEquals } from '@std/assert'
import { nothing, Present } from '@skmtc/core/Nothing'
import { BloodAttribute, BloodNamedArgument } from '@/src/BloodAttribute.ts'
import { BloodBlock } from '@/src/BloodBlock.ts'
import { BloodDocComment } from '@/src/BloodDocComment.ts'
import { BloodMap, BloodOption, BloodVec } from '@/src/BloodGeneric.ts'
import { BloodIndented } from '@/src/BloodIndented.ts'
import { BloodField, BloodVariant } from '@/src/BloodMember.ts'

Deno.test('a block puts each item on a line, one level deeper', () => {
  assertEquals(`${new BloodBlock(['a,', nothing, 'b,'])}`, '{\n    a,\n    b,\n}')
  assertEquals(`${new BloodBlock([])}`, '{}')
})

Deno.test('a block has the items that come after its constructor', () => {
  const items = ['a,']
  const block = new BloodBlock(items)
  items.push('b,')

  assertEquals(`${block}`, '{\n    a,\n    b,\n}')
})

Deno.test('an empty line gets no indent', () => {
  assertEquals(`${new BloodIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('a doc comment has a mark on each line, and none for no text', () => {
  assertEquals(`${new BloodDocComment(new Present('A cake.\n\nWith layers. '))}`, '/// A cake.\n///\n/// With layers.\n')
  assertEquals(`${new BloodDocComment(nothing)}`, '')
  assertEquals(`${new BloodDocComment(new Present(' '))}`, '')
})

Deno.test('an attribute with no arguments renders nothing', () => {
  const rename = new BloodNamedArgument({ name: 'rename', value: '"a-b"' })

  assertEquals(
    `${new BloodAttribute({ name: 'std.Json', arguments: [rename, nothing, 'omit_empty'] })}`,
    '@std.Json(rename: "a-b", omit_empty)\n'
  )
  assertEquals(`${new BloodAttribute({ name: 'std.Json', arguments: [nothing] })}`, '')
})

Deno.test('a field has its comment, its attribute, its type and its default', () => {
  const field = new BloodField({
    name: 'notes',
    type: new BloodOption('str'),
    description: new Present('For the bakers.'),
    attribute: new Present(new BloodAttribute({ name: 'std.Json', arguments: ['omit_empty'] })),
    defaultValue: new Present('.None')
  })

  assertEquals(
    `${field}`,
    '/// For the bakers.\n@std.Json(omit_empty)\npub notes: Option<str> = .None,'
  )
  const bare = new BloodField({
    name: 'id',
    type: 'str',
    description: nothing,
    attribute: nothing,
    defaultValue: nothing
  })

  assertEquals(`${bare}`, 'pub id: str,')
})

Deno.test('a variant holds a type or nothing', () => {
  assertEquals(`${new BloodVariant({ name: 'Lemon', attribute: nothing, type: nothing })}`, 'Lemon,')
  const tags = new BloodVariant({
    name: 'Tags',
    attribute: nothing,
    type: new Present(new BloodVec('str'))
  })

  assertEquals(`${tags}`, 'Tags(Vec<str>),')
})

Deno.test('the generic types of std hold any type', () => {
  assertEquals(`${new BloodOption(new BloodMap(new BloodVec('i64')))}`, 'Option<Map<str, Vec<i64>>>')
})
