import { List } from '@skmtc/core/List'
import { nothing, Present } from '@skmtc/core/Nothing'
import { PhpCommaLines } from '@/src/PhpCommaLines.ts'
import { assertEquals } from '@std/assert'
import { PhpArray, PhpArrayEntry, PhpSpread } from '@/src/PhpArray.ts'
import { PhpBlock } from '@/src/PhpBlock.ts'
import { PhpArrayAccess, PhpPropertyAccess } from '@/src/PhpAccess.ts'
import { PhpCall, PhpMethodCall, PhpNamedArgument, PhpNew, PhpStaticCall } from '@/src/PhpCall.ts'
import { PhpClassName } from '@/src/PhpClassName.ts'
import { PhpDocList, PhpDocMap } from '@/src/PhpDocType.ts'
import {
  PhpArrowFunction,
  PhpIsNotNull,
  PhpMatch,
  PhpMatchArm,
  PhpObjectCast,
  PhpOrNull,
  PhpThrow,
  PhpWhenSet,
} from '@/src/PhpExpression.ts'
import { PhpString } from '@/src/PhpString.ts'
import { PhpClassValue } from '@/src/PhpClassValue.ts'
import { PhpDocBlock, PhpDocLines, PhpDocTag, PhpDocText } from '@/src/PhpDocBlock.ts'
import { PhpEnumCase, PhpEnumValue } from '@/src/PhpEnumValue.ts'
import { PhpFunctionValue } from '@/src/PhpFunctionValue.ts'
import { PhpIndented } from '@/src/PhpIndented.ts'
import { PhpConstructor, PhpMethod, PhpParameter } from '@/src/PhpMethod.ts'
import { PhpMethodSet } from '@/src/PhpMethodSet.ts'
import { PhpNullable } from '@/src/PhpNullable.ts'
import { PhpDocParam } from '@/src/PhpDocBlock.ts'
import { PhpPathFormat, PhpPathLiteral } from '@/src/PhpPathFormat.ts'
import { PhpReturn } from '@/src/PhpReturn.ts'
import { PhpVariable } from '@/src/PhpVariable.ts'

Deno.test('PhpCommaLines puts a comma after each item, the last one too', () => {
  assertEquals(`${new PhpCommaLines(['a', nothing, 'b'])}`, 'a,\nb,')
})

Deno.test('PhpIndented puts four spaces before each line and leaves an empty line empty', () => {
  assertEquals(`${new PhpIndented('a\n\nb')}`, '    a\n\n    b')
})

Deno.test('PhpBlock renders braces on lines of their own', () => {
  assertEquals(
    `${new PhpBlock(['$a = 1;', nothing, 'return $a;'])}`,
    '{\n    $a = 1;\n    return $a;\n}',
  )
  assertEquals(`${new PhpBlock([nothing])}`, '{\n}')
})

Deno.test('PhpBlock reads its items when it renders', () => {
  // The trap: a block that copied the array would miss a late item.
  const statements: string[] = []
  const block = new PhpBlock(statements)

  statements.push('return null;')

  assertEquals(`${block}`, '{\n    return null;\n}')
})

Deno.test('PhpDocBlock renders text and tags, and nothing for neither', () => {
  assertEquals(
    `${new PhpDocBlock({
      description: new Present('A pet.\n\nIt has an owner. '),
      tags: [new PhpDocTag({ name: 'var', value: 'list<Pet>' }), nothing],
    })}`,
    '/**\n * A pet.\n *\n * It has an owner.\n *\n * @var list<Pet>\n */\n',
  )
  assertEquals(`${new PhpDocBlock({ description: new Present('A pet.') })}`, '/**\n * A pet.\n */\n')
  assertEquals(`${new PhpDocBlock({ description: nothing })}`, '')
  assertEquals(`${new PhpDocBlock({ description: new Present('  '), tags: [nothing] })}`, '')
})

Deno.test('PhpDocLines puts the margin of a doc comment before each line', () => {
  assertEquals(`${new PhpDocLines('a\n\nb  ')}`, ' * a\n *\n * b')
})

Deno.test('PhpDocText trims the text and says when there is none', () => {
  assertEquals(`${new PhpDocText(new Present(' a '))}`, 'a')
  assertEquals(new PhpDocText(new Present(' a ')).isNothing(), false)
  assertEquals(new PhpDocText(new Present('  ')).isNothing(), true)
  assertEquals(new PhpDocText(nothing).isNothing(), true)
  // `0` is a value, and it renders.
  assertEquals(`${new PhpDocText(new Present(0))}`, '0')
})

Deno.test('PhpDocBlock reads a description that arrives later, and is absent until then', () => {
  const texts: string[] = []
  const doc = new PhpDocBlock({ description: new Present(new List(texts)) })

  assertEquals(`${doc}`, '')

  texts.push('A pet.')

  assertEquals(`${doc}`, '/**\n * A pet.\n */\n')
})

Deno.test('PhpMatch renders one arm on each line, and a default arm', () => {
  assertEquals(
    `${new PhpMatch({
      subject: new PhpOrNull("$item['kind']"),
      arms: [
        new PhpMatchArm({ pattern: new PhpString('cat'), value: 'Cat::from($item)' }),
        nothing,
        new PhpMatchArm({
          value: new PhpThrow(
            new PhpNew({
              className: '\\UnexpectedValueException',
              arguments: [new PhpString('x')],
            }),
          ),
        }),
      ],
    })}`,
    `match ($item['kind'] ?? null) {
    'cat' => Cat::from($item),
    default => throw new \\UnexpectedValueException('x'),
}`,
  )
})

Deno.test('PhpObjectCast makes a JSON object of an array', () => {
  assertEquals(
    `${new PhpObjectCast(new PhpPropertyAccess({ name: 'labels' }))}`,
    '(object) $this->labels',
  )
})

Deno.test('PhpDocBlock keeps text of the document from ending the comment', () => {
  assertEquals(`${new PhpDocBlock({ description: new Present('a */ b') })}`, '/**\n * a * / b\n */\n')
})

Deno.test('PhpNullable writes the short form or a member of a union', () => {
  assertEquals(`${new PhpNullable({ type: 'Pet', nullable: true })}`, '?Pet')
  assertEquals(`${new PhpNullable({ type: 'Pet', nullable: false })}`, 'Pet')
  assertEquals(
    `${new PhpNullable({ type: 'list<Pet>', nullable: true, union: true })}`,
    'list<Pet>|null',
  )
})

Deno.test('PhpParameter renders a parameter, and a property with its doc comment', () => {
  const none = { defaultValue: nothing, description: nothing }

  assertEquals(`${new PhpParameter({ ...none, name: 'data', type: 'array' })}`, 'array $data')
  assertEquals(
    `${new PhpParameter({ ...none, name: 'rest', type: 'array', defaultValue: new Present('[]') })}`,
    'array $rest = []',
  )
  assertEquals(
    `${new PhpParameter({
      name: 'items',
      type: '?array',
      modifiers: ['public'],
      optional: true,
      defaultValue: nothing,
      description: new Present('The lines.'),
      tags: [new PhpDocTag({ name: 'var', value: 'list<Item>|null' })],
    })}`,
    '/**\n * The lines.\n *\n * @var list<Item>|null\n */\npublic ?array $items = null',
  )
})

Deno.test('PhpConstructor renders one parameter on each line', () => {
  const none = { defaultValue: nothing, description: nothing }

  assertEquals(
    `${new PhpConstructor({
      parameters: [
        new PhpParameter({ ...none, name: 'id', type: 'string', modifiers: ['public'] }),
        new PhpParameter({
          ...none,
          name: 'note',
          type: '?string',
          modifiers: ['public'],
          optional: true,
        }),
      ],
    })}`,
    `public function __construct(
    public string $id,
    public ?string $note = null,
) {
}`,
  )
  assertEquals(
    `${new PhpConstructor({ parameters: ['string $id'], statements: ['$this->id = $id;'] })}`,
    'public function __construct(\n    string $id,\n) {\n    $this->id = $id;\n}',
  )
})

Deno.test('PhpMethod renders its doc comment, its head and its body', () => {
  assertEquals(
    `${new PhpMethod({
      name: 'fromArray',
      modifiers: ['public', 'static'],
      parameters: [
        new PhpParameter({
          name: 'data',
          type: 'array',
          defaultValue: nothing,
          description: nothing,
        }),
      ],
      returnType: 'self',
      description: nothing,
      statements: ['return new self();'],
      tags: [new PhpDocTag({ name: 'param', value: 'array<string, mixed> $data' })],
    })}`,
    `/**
 * @param array<string, mixed> $data
 */
public static function fromArray(array $data): self
{
    return new self();
}`,
  )
})

Deno.test('PhpClassValue renders the interfaces and the members of a class', () => {
  assertEquals(
    `${new PhpClassValue({
      interfaces: ['JsonSerializable'],
      members: ['const A = 1;', nothing, 'const B = 2;'],
    })}`,
    ' implements JsonSerializable\n{\n    const A = 1;\n\n    const B = 2;\n}',
  )
  assertEquals(`${new PhpClassValue({ members: [] })}`, '\n{\n}')
})

Deno.test('PhpEnumValue renders the type of the values and the cases', () => {
  assertEquals(
    `${new PhpEnumValue({
      backing: 'string',
      cases: [
        new PhpEnumCase({ name: 'Pending', value: "'pending'", description: nothing }),
        new PhpEnumCase({
          name: 'Shipped',
          value: "'shipped'",
          description: new Present('On its way.'),
        }),
      ],
    })}`,
    `: string
{
    case Pending = 'pending';
    /**
     * On its way.
     */
    case Shipped = 'shipped';
}`,
  )
})

Deno.test('PhpArray renders one entry on each line, and [] for none', () => {
  assertEquals(
    `${new PhpArray([
      new PhpArrayEntry({ key: "it's", value: '$this->id' }),
      nothing,
      new PhpSpread('$extra'),
    ])}`,
    "[\n    'it\\'s' => $this->id,\n    ...$extra,\n]",
  )
  assertEquals(`${new PhpArray([])}`, '[]')
})

Deno.test('PhpNew renders one argument on each line when it is asked to', () => {
  assertEquals(
    `${new PhpNew({
      className: 'self',
      arguments: [new PhpNamedArgument({ name: 'id', value: "$data['id']" })],
      lines: true,
    })}`,
    "new self(\n    id: $data['id'],\n)",
  )
  assertEquals(`${new PhpNew({ className: 'self', arguments: [], lines: true })}`, 'new self()')
  assertEquals(
    `${new PhpNew({ className: 'Pets', arguments: ['$a', nothing, '$b'] })}`,
    'new Pets($a, $b)',
  )
})

Deno.test('the three calls render the callee before the arguments', () => {
  assertEquals(`${new PhpCall({ callee: 'count', arguments: ['$a'] })}`, 'count($a)')
  assertEquals(
    `${new PhpStaticCall({ className: 'Pet', method: 'from', arguments: ['$a'] })}`,
    'Pet::from($a)',
  )
  assertEquals(
    `${new PhpMethodCall({
      object: new PhpPropertyAccess({ name: 'transport' }),
      method: 'request',
      arguments: [new PhpNamedArgument({ name: 'method', value: new PhpString("it's") })],
      lines: true,
    })}`,
    "$this->transport->request(\n    method: 'it\\'s',\n)",
  )
})

Deno.test('the producers of an expression render PHP that reads a decoded value', () => {
  const key = new PhpArrayAccess({ array: '$attributes', key: "ship'to" })

  assertEquals(`${key}`, "$attributes['ship\\'to']")
  assertEquals(`${new PhpOrNull(key)}`, "$attributes['ship\\'to'] ?? null")
  assertEquals(
    `${new PhpWhenSet({ subject: '$a', value: 'Pet::from($a)' })}`,
    'isset($a) ? Pet::from($a) : null',
  )
  assertEquals(`${new PhpIsNotNull('$value')}`, '$value !== null')
  assertEquals(
    `${new PhpArrowFunction({
      parameters: ['mixed $item'],
      returnType: 'Pet',
      body: 'Pet::from($item)',
    })}`,
    'static fn (mixed $item): Pet => Pet::from($item)',
  )
})

Deno.test('the doc types say what an array holds', () => {
  assertEquals(`${new PhpDocList('Pet')}`, 'list<Pet>')
  assertEquals(`${new PhpDocMap(new Present('int'))}`, 'array<string, int>')
  assertEquals(`${new PhpDocMap(nothing)}`, 'array<string, mixed>')
  assertEquals(
    `${new PhpDocParam({ type: new PhpDocList('Pet'), name: 'pets' })}`,
    'list<Pet> $pets',
  )
})

Deno.test('PhpClassName reads a full name, and writes it back', () => {
  const guzzle = PhpClassName.parse('GuzzleHttp\\Exception\\GuzzleException')

  assertEquals(guzzle.namespace, 'GuzzleHttp\\Exception')
  assertEquals(guzzle.short, 'GuzzleException')
  assertEquals(`${guzzle}`, 'GuzzleHttp\\Exception\\GuzzleException')

  const own = PhpClassName.parse('JsonSerializable')

  assertEquals(own.namespace, '')
  assertEquals(`${own}`, 'JsonSerializable')
})

Deno.test('PhpPathLiteral writes a path with no parameter as it is read', () => {
  assertEquals(`${new PhpPathLiteral(new PhpPathFormat('/pets/100%'))}`, "'pets/100%'")
  assertEquals(`${new PhpPathFormat('/pets/100%/{id}')}`, "'pets/100%%/%s'")
})

Deno.test('PhpReturn ends a method with a value', () => {
  assertEquals(`${new PhpReturn(new PhpArray([]))}`, 'return [];')
})

Deno.test('PhpFunctionValue renders the parameters, the return type and the body', () => {
  assertEquals(
    `${new PhpFunctionValue({
      parameters: [
        new PhpParameter({
          name: 'petId',
          type: 'int',
          defaultValue: nothing,
          description: nothing,
        }),
        nothing,
      ],
      returnType: 'Pet',
      statements: ['return Pet::fromArray($data);'],
    })}`,
    '(int $petId): Pet\n{\n    return Pet::fromArray($data);\n}',
  )
})

Deno.test('PhpMethodSet reads its methods when it renders', () => {
  // The trap: a set that copied the array would miss a method that an Index gets later.
  const methods: string[] = []
  const set = new PhpMethodSet({ members: ['public int $a;', nothing], methods })

  methods.push('public function b(): void\n{\n}')

  assertEquals(`${set}`, 'public int $a;\n\npublic function b(): void\n{\n}')
})

Deno.test('PhpPathFormat writes the format of sprintf and lists the placeholders', () => {
  const format = new PhpPathFormat('/pets/{petId}/toys/{toy-id}')

  assertEquals(`${format}`, "'pets/%s/toys/%s'")
  assertEquals(format.placeholders, ['petId', 'toy-id'])
})

Deno.test('PhpPathFormat escapes a percent sign and a quote of the path', () => {
  assertEquals(`${new PhpPathFormat("/50%/it's")}`, "'50%%/it\\'s'")
  assertEquals(new PhpPathFormat('/pets').placeholders, [])
})

Deno.test('PhpVariable writes the dollar sign before the name', () => {
  assertEquals(`${new PhpVariable('petId')}`, '$petId')
})
