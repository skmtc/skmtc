import type { GenerateContextType } from '@skmtc/core/generate'
import { assertEquals } from '@std/assert'
import { CsAliasTarget } from '@/src/CsAliasTarget.ts'
import { CsAttribute, CsAttributes } from '@/src/CsAttribute.ts'
import { CsBlock } from '@/src/CsBlock.ts'
import { CsCallChain } from '@/src/CsCallChain.ts'
import { CsClassValue } from '@/src/CsClassValue.ts'
import { CsDefinition, isCsAttributed, isCsDocumented, isCsTyped } from '@/src/CsDefinition.ts'
import { CsDocComment } from '@/src/CsDocComment.ts'
import { CsEnum, CsEnumMember } from '@/src/CsEnum.ts'
import { CsGeneric } from '@/src/CsGeneric.ts'
import { CsHeritage } from '@/src/CsHeritage.ts'
import { CsIndented } from '@/src/CsIndented.ts'
import { CsList } from '@/src/CsList.ts'
import { CsMethodValue } from '@/src/CsMethodValue.ts'
import { CsNullable } from '@/src/CsNullable.ts'
import { CsParameter } from '@/src/CsParameter.ts'
import { CsProperty } from '@/src/CsProperty.ts'
import { CsQualifiedName } from '@/src/CsQualifiedName.ts'
import { CsRecord } from '@/src/CsRecord.ts'
import {
  createAlias,
  createClass,
  createEnum,
  createMethod,
  createRecord
} from '@/src/createIdentifier.ts'

// A definition reads one flag of the context when it is made. The engine
// is not a part of these tests, so the context is a claim here.
const context = { capturesRender: false } as GenerateContextType

Deno.test('CsList leaves out an absent item and keeps a falsy value', () => {
  assertEquals(`${CsList.toArguments(['a', undefined, null, 0, ''])}`, 'a, 0, ')
  assertEquals(`${CsList.toLines(['a', 'b'])}`, 'a\nb')
  assertEquals(`${CsList.toParagraphs(['a', 'b'])}`, 'a\n\nb')
  assertEquals(`${CsList.toMembers(['A', 'B'])}`, 'A,\n\nB')
})

Deno.test('CsIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new CsIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('CsBlock renders braces on lines of their own', () => {
  assertEquals(`${new CsBlock(['int a;', undefined, 'int b;'])}`, '{\n    int a;\n\n    int b;\n}')
  assertEquals(`${new CsBlock([undefined])}`, '{\n}')
})

Deno.test('CsBlock reads its members when it renders', () => {
  // The trap: a list can get its members after the constructor ran. A
  // block that copied the array would render no member.
  const members: string[] = []
  const block = new CsBlock(members)

  members.push('int a;')

  assertEquals(`${block}`, '{\n    int a;\n}')
})

Deno.test('CsDocComment renders a summary, and nothing for no text', () => {
  assertEquals(
    `${new CsDocComment('A pet.\n\nIt has an owner. ')}`,
    '/// <summary>\n/// A pet.\n///\n/// It has an owner.\n/// </summary>\n'
  )
  assertEquals(`${new CsDocComment(undefined)}`, '')
  assertEquals(`${new CsDocComment('  ')}`, '')
})

Deno.test('CsDocComment writes the signs of XML as entities', () => {
  assertEquals(
    `${new CsDocComment('a < b && List<Pet>')}`,
    '/// <summary>\n/// a &lt; b &amp;&amp; List&lt;Pet&gt;\n/// </summary>\n'
  )
})

Deno.test('CsDocComment keeps each line of the text inside the comment', () => {
  // The trap: C# ends a line at U+2028 too, and the text after it would be code.
  const text = ['a', 'b', 'c', 'd'].join(String.fromCharCode(0x2028)).replace('b', 'b\r\nb2\rb3')

  assertEquals(
    `${new CsDocComment(text)}`,
    '/// <summary>\n/// a\n/// b\n/// b2\n/// b3\n/// c\n/// d\n/// </summary>\n'
  )
  assertEquals(`${new CsDocComment('a\0b')}`, '/// <summary>\n/// ab\n/// </summary>\n')
})

Deno.test('CsAttribute renders its arguments, and no brackets for none', () => {
  assertEquals(`${new CsAttribute({ name: 'JsonPropertyName', arguments: ['"id"'] })}`, '[JsonPropertyName("id")]\n')
  assertEquals(
    `${new CsAttribute({ name: 'Range', arguments: [0, undefined, 10] })}`,
    '[Range(0, 10)]\n'
  )
  assertEquals(`${new CsAttribute({ name: 'Obsolete' })}`, '[Obsolete]\n')
})

Deno.test('CsAttributes renders each attribute on a line, and nothing for none', () => {
  assertEquals(
    `${new CsAttributes([new CsAttribute({ name: 'A' }), undefined, new CsAttribute({ name: 'B' })])}`,
    '[A]\n[B]\n'
  )
  assertEquals(`${new CsAttributes([])}`, '')
})

Deno.test('CsProperty renders its comment, its attributes and the required mark', () => {
  assertEquals(
    `${new CsProperty({
      name: 'Name',
      type: 'string',
      required: true,
      description: 'The name of the pet.',
      attributes: [new CsAttribute({ name: 'JsonPropertyName', arguments: ['"name"'] })]
    })}`,
    `/// <summary>
/// The name of the pet.
/// </summary>
[JsonPropertyName("name")]
public required string Name { get; init; }`
  )
  assertEquals(
    `${new CsProperty({ name: 'Tag', type: 'string?', required: false })}`,
    'public string? Tag { get; init; }'
  )
})

Deno.test('CsRecord renders its members below the head, with a blank line between', () => {
  const record = new CsRecord([
    new CsProperty({ name: 'Id', type: 'long', required: true }),
    new CsProperty({ name: 'Name', type: 'string?', required: false })
  ])

  assertEquals(
    `${createRecord('Pet')}${record}`,
    `public sealed partial record Pet
{
    public required long Id { get; init; }

    public string? Name { get; init; }
}`
  )
})

Deno.test('CsEnum renders a comma between its members', () => {
  const value = new CsEnum([
    new CsEnumMember({
      name: 'Available',
      attributes: [new CsAttribute({ name: 'JsonStringEnumMemberName', arguments: ['"available"'] })]
    }),
    new CsEnumMember({ name: 'Sold' })
  ])

  assertEquals(
    `${createEnum('PetStatus')}${value}`,
    `public enum PetStatus
{
    [JsonStringEnumMemberName("available")]
    Available,

    Sold
}`
  )
})

Deno.test('CsHeritage renders the base of a class with no body', () => {
  assertEquals(
    `${createClass('Tags')}${new CsHeritage([new CsGeneric({ name: 'List', arguments: ['string'] })])}`,
    'public sealed partial class Tags : List<string>;'
  )
})

Deno.test('CsAliasTarget ends the alias, and CsQualifiedName writes the namespace', () => {
  const target = new CsQualifiedName({ namespace: 'System', name: 'Guid' })

  assertEquals(`${createAlias('PetId')}${new CsAliasTarget(target)}`, 'global using PetId = System.Guid;')
  assertEquals(`${new CsQualifiedName({ namespace: undefined, name: 'string' })}`, 'string')
})

Deno.test('CsGeneric renders its type arguments', () => {
  assertEquals(
    `${new CsGeneric({ name: 'IReadOnlyDictionary', arguments: ['string', 'Pet'] })}`,
    'IReadOnlyDictionary<string, Pet>'
  )
})

Deno.test('CsNullable writes the mark only for a type that can be null', () => {
  assertEquals(`${new CsNullable({ type: 'string', nullable: true })}`, 'string?')
  assertEquals(`${new CsNullable({ type: 'string', nullable: false })}`, 'string')
})

Deno.test('CsDefinition reads the comment and the attributes of its value', () => {
  const value = {
    description: 'The state of a pet.',
    attributes: new CsAttributes([new CsAttribute({ name: 'Flags' })]),
    toString: () => `${new CsEnum([new CsEnumMember({ name: 'Sold' })])}`
  }

  assertEquals(isCsDocumented(value), true)
  assertEquals(isCsAttributed(value), true)
  // An `attributes` field of another kind is not this protocol.
  assertEquals(isCsAttributed({ attributes: [] }), false)

  assertEquals(
    `${new CsDefinition({ context, identifier: createEnum('PetStatus'), value })}`,
    `/// <summary>
/// The state of a pet.
/// </summary>
[Flags]
public enum PetStatus
{
    Sold
}`
  )
})

Deno.test('a description argument comes before the description of the value', () => {
  const value = { description: 'From the value.', toString: () => ';' }

  assertEquals(
    `${new CsDefinition({
      context,
      identifier: createRecord('Pet'),
      value,
      description: 'From the argument.'
    })}`,
    '/// <summary>\n/// From the argument.\n/// </summary>\npublic sealed partial record Pet;'
  )
})

Deno.test('an alias has no comment above it', () => {
  // The trap: the compiler warns about a documentation comment above a using.
  assertEquals(
    `${new CsDefinition({
      context,
      identifier: createAlias('PetId'),
      value: new CsAliasTarget('string'),
      description: 'The id of a pet.'
    })}`,
    'global using PetId = string;'
  )
})

Deno.test('CsParameter writes a default value only when it has one', () => {
  assertEquals(`${new CsParameter({ name: 'petId', type: 'long' })}`, 'long petId')
  assertEquals(
    `${new CsParameter({
      name: 'limit',
      type: 'long?',
      defaultValue: 'null'
    })}`,
    'long? limit = null'
  )
})

Deno.test('CsMethodValue renders the parameters and the body below them', () => {
  assertEquals(
    `${new CsMethodValue({
      parameters: [new CsParameter({ name: 'petId', type: 'long' }), undefined, 'string name'],
      statements: ['var pet = Find(petId);', undefined, 'return pet;']
    })}`,
    `(long petId, string name)
{
    var pet = Find(petId);

    return pet;
}`
  )
})

Deno.test('CsCallChain puts each call on a line, and is the value with no calls', () => {
  assertEquals(
    `${new CsCallChain({
      target: 'new Request()',
      calls: ['.With(1)', undefined, '.With(2)']
    })}`,
    `new Request()
    .With(1)
    .With(2)`
  )
  assertEquals(`${new CsCallChain({ target: 'new Request()', calls: [] })}`, 'new Request()')
})

Deno.test('CsClassValue reads its members when it renders', () => {
  const members: string[] = []
  const value = new CsClassValue({ parameters: ['ApiClient client'], members })

  members.push('public void First() { }', 'public void Second() { }')

  assertEquals(
    `${value}`,
    `(ApiClient client)
{
    public void First() { }

    public void Second() { }
}`
  )
})

Deno.test('a method takes its return type from its value, then from its identifier', () => {
  const value = { returnType: 'Task<Pet>', toString: () => '() { }' }

  assertEquals(isCsTyped(value), true)
  assertEquals(isCsTyped({ returnType: undefined }), false)

  assertEquals(
    `${new CsDefinition({
      context,
      identifier: createMethod('GetPetAsync', 'Task'),
      value
    })}`,
    'public Task<Pet> GetPetAsync() { }'
  )
  assertEquals(
    `${new CsDefinition({
      context,
      identifier: createMethod('Ping', 'bool'),
      value: '() { }'
    })}`,
    'public bool Ping() { }'
  )
  assertEquals(`${createMethod('Ping')}`, 'public void Ping')
})

Deno.test('a value gives a return type to a method only', () => {
  // The trap: a record whose value has a field named `returnType`.
  const value = { returnType: 'string', toString: () => ';' }

  assertEquals(
    `${new CsDefinition({ context, identifier: createRecord('Pet'), value })}`,
    'public sealed partial record Pet;'
  )
})
