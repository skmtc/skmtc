/** The key of `x-skmtc-pattern`: the id of the pattern that a schema or an operation is for. */
export const PATTERN_TAG = 'x-skmtc-pattern'

type Part = Record<string, unknown>

/** A pattern in a component schema. */
export type ModelPattern = {
  kind: 'model'
  /** The name of the pattern. The schema `subject` has it in `x-skmtc-pattern`. */
  id: string
  /** What is in the document. */
  title: string
  /** Why it needs care in a generator. */
  why: string
  /** The component schema that has the pattern. */
  subject: string
  /** The component schemas of the pattern, in OpenAPI 3.1. `subject` is one of them. */
  schemas: Part
}

/** A pattern in an operation. */
export type OperationPattern = {
  kind: 'operation'
  /** The name of the pattern. The operation has it in `x-skmtc-pattern`. */
  id: string
  /** What is in the document. */
  title: string
  /** Why it needs care in a generator. */
  why: string
  /** The path of the operation. */
  path: string
  /** The method of the operation. */
  method: 'get' | 'put' | 'post' | 'delete' | 'patch' | 'head'
  /** The operation, in OpenAPI 3.1. */
  operation: Part
  /** The component schemas that the operation refers to. */
  schemas?: Part
  /** Other parts of the document that the pattern needs. */
  document?: Part
}

/**
 * One pattern of Cake Shop Names: a part of a valid document that core parses
 * with no issue, and that is hard to render. Each pattern is in the document
 * once, under a name of its own.
 */
export type Pattern = ModelPattern | OperationPattern

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const integer = { type: 'integer' }
const dateTime = { type: 'string', format: 'date-time' }
const object = (properties: Part, required: string[] = []) => ({
  type: 'object',
  ...(required.length > 0 ? { required } : {}),
  properties
})
const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })
const ok = (schema: unknown) => ({ '200': { description: 'The result.', ...json(schema) } })
const done = { '204': { description: 'Done.' } }
const query = (name: string, schema: unknown, more: Part = {}) => ({
  name,
  in: 'query',
  schema,
  ...more
})
const header = (name: string, schema: unknown) => ({ name, in: 'header', schema })
const inPath = (name: string, schema: unknown = text) => ({
  name,
  in: 'path',
  required: true,
  schema
})
const stringOrInteger = { oneOf: [text, integer] }
/** A string with one allowed value. */
const only = (value: string) => ({ type: 'string', const: value })

const modelPatterns: ModelPattern[] = [
  // Names of properties
  {
    kind: 'model',
    id: 'property-keys-clash-after-change-of-case',
    title: 'An object has property keys that give one name in the code',
    why: 'After the change of case that a language asks for, `bakerId`, `baker_id` and `baker-id` are one field name.',
    subject: 'BakerKeys',
    schemas: {
      BakerKeys: object({ bakerId: text, baker_id: text, 'baker-id': text }, ['bakerId'])
    }
  },
  {
    kind: 'model',
    id: 'property-keys-clash-in-other-order',
    title: 'The same keys as another object, in another order',
    why: 'The name of a field must not depend on the order of the keys in the document.',
    subject: 'BakerKeysReversed',
    schemas: {
      BakerKeysReversed: object({ 'baker-id': text, baker_id: text, bakerId: text }, ['bakerId'])
    }
  },
  {
    kind: 'model',
    id: 'inline-types-whose-places-give-one-name',
    title: 'Two properties with inline types have keys that give one type name',
    why: 'The inline types of `kind` and `Kind`, and of `ship_to` and `shipTo`, ask for one name, and each must keep its own content.',
    subject: 'Parcel',
    schemas: {
      Parcel: object({
        kind: { type: 'string', enum: ['box', 'bag'] },
        Kind: { type: 'string', enum: ['cold', 'warm'] },
        ship_to: object({ street: text }),
        shipTo: object({ city: text })
      })
    }
  },
  {
    kind: 'model',
    id: 'property-keys-that-differ-only-in-a-symbol',
    title: 'Two property keys differ only in a symbol',
    why: 'With the symbol removed, `@id` and `_id` give the name that is the key `id`.',
    subject: 'LinkedCake',
    schemas: { LinkedCake: object({ '@id': text, id: text, _id: text }) }
  },
  {
    kind: 'model',
    id: 'property-key-equal-to-escaped-name-of-another',
    title: 'A property key is the name that another key gets after an escape',
    why: 'A generator escapes a reserved name with a suffix (`date` to `date_`, `class` to `class_`), and that name is the key of another property.',
    subject: 'BakingDay',
    schemas: {
      BakingDay: object({
        date: { type: 'string', format: 'date' },
        date_: text,
        class: text,
        class_: text,
        model_x: text,
        model_x_: text
      })
    }
  },
  {
    kind: 'model',
    id: 'property-key-equal-to-numbered-name',
    title: 'A property key is the name that the second of two equal names gets',
    why: 'The number that a generator adds to make a name unique (`id_2`) is a key too.',
    subject: 'NumberedCake',
    schemas: { NumberedCake: object({ '@id': text, id: text, id_2: text, id2: text }) }
  },
  {
    kind: 'model',
    id: 'empty-property-key',
    title: 'A property has the empty string as its key',
    why: 'An empty key gives no name at all.',
    subject: 'BlankLabel',
    schemas: { BlankLabel: object({ '': text, field_: text, label: text }) }
  },
  {
    kind: 'model',
    id: 'property-key-not-an-identifier',
    title: 'A property key is not a name that code can have',
    why: 'The key has no letter, starts with a digit, or has a hyphen, a space or a dot. The field needs another name, and the JSON must keep the key.',
    subject: 'Reactions',
    schemas: {
      Reactions: object({
        '+1': integer,
        '-1': integer,
        '2nd': text,
        'sold-out': { type: 'boolean' },
        'best before': dateTime,
        'box.size': text,
        'to-string': text
      })
    }
  },
  {
    kind: 'model',
    id: 'property-key-that-is-a-number',
    title: 'Property keys that are numbers, beside `additionalProperties`',
    why: 'A number is not a field name, and the map for the other keys must not take these.',
    subject: 'StarCounts',
    schemas: {
      StarCounts: {
        ...object({ '1': integer, '5': integer, '200': integer, '404': integer }),
        additionalProperties: integer
      }
    }
  },
  {
    kind: 'model',
    id: 'property-key-with-quote-or-backslash',
    title: 'A property key has a quote, an apostrophe, a backslash or a `$`',
    why: 'The key is written into a string of the code, where these characters need an escape.',
    subject: 'QuotedKeys',
    schemas: {
      QuotedKeys: object({
        'a "quoted" \\ key': text,
        "baker's": text,
        $price: text,
        'new\nline': text
      })
    }
  },
  {
    kind: 'model',
    id: 'name-with-no-ascii-letter',
    title: 'Property keys in a script with no case',
    why: 'A change of case does nothing to the key, and it is not a plain identifier in each language. A component key cannot have these characters.',
    subject: 'Menu',
    schemas: { Menu: object({ 名前: text, 价格: integer, ケーキ: text, café: text }) }
  },
  {
    kind: 'model',
    id: 'property-named-as-keyword',
    title: 'A property is named as a keyword or a built-in name of a language',
    why: 'The field needs another name in the code. Each language has its own words, so the object has the words of each.',
    subject: 'Keywords',
    schemas: {
      Keywords: object(
        Object.fromEntries(
          [
            'abstract',
            'as',
            'async',
            'await',
            'break',
            'case',
            'catch',
            'class',
            'continue',
            'def',
            'default',
            'defer',
            'do',
            'else',
            'end',
            'enum',
            'extends',
            'false',
            'final',
            'fn',
            'for',
            'func',
            'function',
            'given',
            'go',
            'if',
            'impl',
            'import',
            'in',
            'interface',
            'internal',
            'is',
            'lambda',
            'let',
            'match',
            'mod',
            'namespace',
            'new',
            'nil',
            'None',
            'null',
            'object',
            'operator',
            'package',
            'private',
            'protocol',
            'public',
            'range',
            'receive',
            'return',
            'self',
            'Self',
            'static',
            'struct',
            'super',
            'switch',
            'this',
            'throw',
            'trait',
            'true',
            'try',
            'type',
            'typeof',
            'use',
            'val',
            'var',
            'void',
            'when',
            'where',
            'while',
            'with',
            'yield'
          ].map(word => [word, text])
        ),
        ['class', 'type']
      )
    }
  },
  {
    kind: 'model',
    id: 'property-named-as-built-in-name',
    title: 'A property is named as a type or a function that the language gives',
    why: 'The field hides a name that the generated code reads: `date`, `list`, `string`, `id`, `len`, `print`.',
    subject: 'BuiltIns',
    schemas: {
      BuiltIns: object(
        Object.fromEntries(
          [
            'any',
            'array',
            'bool',
            'bytes',
            'date',
            'datetime',
            'dict',
            'error',
            'float',
            'id',
            'int',
            'len',
            'list',
            'map',
            'print',
            'set',
            'str',
            'string',
            'time',
            'tuple'
          ].map(word => [word, text])
        )
      )
    }
  },
  {
    kind: 'model',
    id: 'property-named-as-member-of-generated-type',
    title: 'A property has the name of its own type, or of a member that each generated type has',
    why: 'The field hides or declares again that member: `equals` and `hashCode` in a record, `init` and `hashValue` in Swift, `copy` in a data class, `from` and `jsonSerialize` in PHP, `to_h` and `inspect` in Ruby, `model_config` in pydantic.',
    subject: 'Members',
    schemas: {
      Members: object({
        members: text,
        Members: text,
        equals: text,
        hashCode: text,
        toString: text,
        getClass: text,
        init: text,
        hashValue: text,
        description: text,
        copy: text,
        from: text,
        jsonSerialize: text,
        to_h: text,
        inspect: text,
        model_config: text,
        model_fields: text,
        keys: text,
        values: text,
        items: text
      })
    }
  },
  {
    kind: 'model',
    id: 'property-key-with-capital-letter',
    title: 'Property keys that differ from another key only in their first capital letter',
    why: 'In Erlang a word with a capital letter is a variable and no plain atom. In Go each field starts with a capital, so `Type` and `type` give one field.',
    subject: 'CapitalKeys',
    schemas: { CapitalKeys: object({ Type: text, type: text, ID: text, Id: text }) }
  },
  {
    kind: 'model',
    id: 'property-named-ref',
    title: 'A property has the key `$ref`',
    why: 'The key is the word that OpenAPI uses for a reference, and it is no name that code can have.',
    subject: 'Pointer',
    // One property only: with a second one, the rule `no-$ref-siblings` reads
    // the map of properties as a reference with a sibling.
    schemas: { Pointer: object({ $ref: { type: 'string', format: 'uri' } }) }
  },
  {
    kind: 'model',
    id: 'property-named-as-additional-properties-field',
    title: 'An object with `additionalProperties` has a property with that name',
    why: 'The property has the name that a generator gives the field for the other keys of the JSON.',
    subject: 'Extras',
    schemas: {
      Extras: {
        ...object({ additionalProperties: text, additional_properties: text, extra: text }),
        additionalProperties: text
      }
    }
  },

  // Maps
  {
    kind: 'model',
    id: 'properties-and-additional-properties',
    title: 'An object has `properties` and `additionalProperties` of a scalar',
    why: 'The type needs its fields and a map for the other keys, and reading and writing must keep the two apart.',
    subject: 'Toppings',
    schemas: {
      Toppings: {
        ...object({ base: text, count: integer }, ['base']),
        additionalProperties: integer
      }
    }
  },
  {
    kind: 'model',
    id: 'properties-and-additional-properties-of-reference',
    title: 'An object has `properties` and `additionalProperties` of a reference',
    why: 'The other keys hold a model, so the map needs the code that reads and writes that model.',
    subject: 'Shelf',
    schemas: {
      Shelf: { ...object({ label: text }), additionalProperties: ref('ShelfSlot') },
      ShelfSlot: object({ cakeId: text }, ['cakeId'])
    }
  },
  {
    kind: 'model',
    id: 'properties-and-additional-properties-true',
    title: 'An object has `properties` and `additionalProperties: true`',
    why: 'The other keys hold any JSON value, which has no type.',
    subject: 'OpenBox',
    schemas: { OpenBox: { ...object({ label: text }), additionalProperties: true } }
  },
  {
    kind: 'model',
    id: 'map-of-maps',
    title: 'A property is a map whose values are maps of a reference',
    why: 'Each level needs its own code to read and write.',
    subject: 'Roster',
    schemas: {
      Roster: object({
        bakersByShift: {
          type: 'object',
          additionalProperties: { type: 'object', additionalProperties: ref('RosterBaker') }
        }
      }),
      RosterBaker: object({ name: text }, ['name'])
    }
  },
  {
    kind: 'model',
    id: 'required-map-property',
    title: 'A required property is a map of any value',
    why: 'The map is always there, and its values have no type.',
    subject: 'Labels',
    schemas: {
      Labels: object(
        {
          loose: { type: 'object', additionalProperties: true },
          empty: { type: 'object', additionalProperties: {} }
        },
        ['loose']
      )
    }
  },

  // Required, read and write, null
  {
    kind: 'model',
    id: 'read-only-and-write-only-properties',
    title: 'An object has a required `readOnly` property and a required `writeOnly` property',
    why: 'Each is required in one direction only, so one type cannot be right for a request and for a response.',
    subject: 'Account',
    schemas: {
      Account: object(
        {
          id: { type: 'string', readOnly: true },
          password: { type: 'string', writeOnly: true },
          name: text
        },
        ['id', 'password', 'name']
      )
    }
  },
  {
    kind: 'model',
    id: 'nullable-component',
    title: 'A component allows null itself, and another model has a required reference to it',
    why: 'The null belongs to the component and not to the property, so each place that refers to it must allow null.',
    subject: 'Sponsor',
    schemas: {
      Sponsor: { type: ['object', 'null'], properties: { name: text }, required: ['name'] },
      SponsoredCake: object({ sponsor: ref('Sponsor') }, ['sponsor'])
    }
  },
  {
    kind: 'model',
    id: 'required-nullable-property',
    title: 'A property is required and can be null',
    why: 'The key is always there and `null` is a value, so the field is optional in the type and is always written.',
    subject: 'Batch',
    schemas: {
      Batch: object(
        {
          soldOutAt: { type: ['string', 'null'], format: 'date-time' },
          note: { type: ['string', 'null'] },
          count: { type: ['integer', 'null'] }
        },
        ['soldOutAt', 'note', 'count']
      )
    }
  },
  {
    kind: 'model',
    id: 'nullable-reference-property',
    title: 'A required property is a reference or null',
    why: 'The generator must read it as the model or null, and not as a union of two types or as an intersection.',
    subject: 'Handover',
    schemas: {
      Handover: object(
        {
          from: { anyOf: [ref('HandoverBaker'), { type: 'null' }] },
          to: { oneOf: [ref('HandoverBaker'), { type: 'null' }] }
        },
        ['from']
      ),
      HandoverBaker: object({ name: text }, ['name'])
    }
  },
  {
    kind: 'model',
    id: 'array-of-nullable-items',
    title: 'A property is an array whose items can be null',
    why: 'The null belongs to the item and not to the array.',
    subject: 'Timeline',
    schemas: {
      Timeline: object({
        stamps: { type: 'array', items: { type: ['string', 'null'], format: 'date-time' } },
        counts: { type: 'array', items: { type: ['integer', 'null'] } }
      })
    }
  },
  {
    kind: 'model',
    id: 'nullable-array-property',
    title: 'A property is an array that can be null',
    why: 'The array itself can be null, which is not an empty array.',
    subject: 'Guests',
    schemas: {
      Guests: object(
        {
          names: { type: ['array', 'null'], items: text },
          tables: { type: ['array', 'null'], items: ref('GuestTable') }
        },
        ['names']
      ),
      GuestTable: object({ seats: integer })
    }
  },
  {
    kind: 'model',
    id: 'object-with-no-required-property',
    title: 'An object has no required property',
    why: 'With no property set, the JSON is `{}`. Some languages write an empty list for it.',
    subject: 'Preferences',
    schemas: { Preferences: object({ nuts: { type: 'boolean' }, candles: integer }) }
  },

  // Components that are no object
  {
    kind: 'model',
    id: 'scalar-component',
    title: 'A component is a scalar, and an object refers to each',
    why: 'Some languages have no declaration for it, so each place that refers to it holds the scalar.',
    subject: 'CakeCode',
    schemas: {
      CakeCode: text,
      BakedAt: dateTime,
      BakedOn: { type: 'string', format: 'date' },
      PhotoBytes: { type: 'string', format: 'byte' },
      SliceCount: integer,
      BigCount: { type: 'integer', format: 'int64' },
      Weight: { type: 'number' },
      Ratio: { type: 'number', format: 'float' },
      IsVegan: { type: 'boolean' },
      ScalarHolder: object(
        {
          code: ref('CakeCode'),
          bakedAt: ref('BakedAt'),
          bakedOn: ref('BakedOn'),
          photo: ref('PhotoBytes'),
          slices: ref('SliceCount'),
          big: ref('BigCount'),
          weight: ref('Weight'),
          ratio: ref('Ratio'),
          vegan: ref('IsVegan'),
          codes: { type: 'array', items: ref('CakeCode') }
        },
        ['code', 'bakedAt']
      )
    }
  },
  {
    kind: 'model',
    id: 'array-component',
    title: 'A component is an array of strings or of a reference',
    why: 'An array has no class in some languages, so each place that refers to it holds the type of its item.',
    subject: 'Layers',
    schemas: {
      Layers: { type: 'array', items: ref('Layer') },
      LayerNames: { type: 'array', items: text },
      Layer: object({ flavor: text }, ['flavor']),
      LayerHolder: object({ layers: ref('Layers'), names: ref('LayerNames') }, ['layers'])
    }
  },
  {
    kind: 'model',
    id: 'array-component-of-inline-objects',
    title: 'A component is an array whose items are an inline object',
    why: 'The array has no class, and the class of its item has no name from the document.',
    subject: 'Deliveries',
    schemas: {
      Deliveries: { type: 'array', items: object({ at: dateTime, boxes: integer }, ['at']) },
      DeliveryDay: object({ deliveries: ref('Deliveries') })
    }
  },
  {
    kind: 'model',
    id: 'any-value-schema',
    title: 'A component and a property have the empty schema',
    why: 'The value can be any JSON value, so it has no type and no declaration.',
    subject: 'Anything',
    schemas: {
      Anything: {},
      AnythingHolder: object(
        { value: ref('Anything'), other: {}, list: { type: 'array', items: {} } },
        ['value']
      )
    }
  },
  {
    kind: 'model',
    id: 'object-with-no-properties',
    title: 'A component and a property are an object with nothing else',
    why: 'It is an object that says nothing about its keys.',
    subject: 'Bag',
    schemas: {
      Bag: { type: 'object' },
      BagHolder: object({ bag: ref('Bag'), inline: { type: 'object' } })
    }
  },
  {
    kind: 'model',
    id: 'component-that-is-only-a-reference',
    title: 'A component is only a reference to another component',
    why: 'It is the same schema as its target, and some languages have no second name for a type.',
    subject: 'DessertHolder',
    schemas: {
      Dessert: ref('Pastry'),
      Pastry: object({ name: text }, ['name']),
      DessertHolder: object({ dessert: ref('Dessert') })
    }
  },
  {
    kind: 'model',
    id: 'reference-to-reference-component',
    title: 'A component is a reference to a component that is only a reference',
    why: 'The generator must follow the chain of references to its end.',
    subject: 'TreatHolder',
    schemas: {
      Treat: ref('Sweet'),
      Sweet: ref('Candy'),
      Candy: object({ sugar: integer }),
      TreatAlias: ref('TreatCode'),
      TreatCode: text,
      TreatHolder: object({ treat: ref('Treat'), code: ref('TreatAlias') })
    }
  },

  // Enums
  {
    kind: 'model',
    id: 'enum-values-not-identifiers',
    title: 'A string enum has values that are no names',
    why: 'A value with no letter and no digit gives no case name of its own, and neither does an empty value or one that starts with a digit.',
    subject: 'Mark',
    schemas: {
      Mark: {
        type: 'string',
        enum: ['+1', '-1', '', '=', '2nd', 'sold-out', 'best before', '*', '%']
      }
    }
  },
  {
    kind: 'model',
    id: 'nullable-enum-with-null-value',
    title: 'A string enum allows null and has `null` in its values',
    why: '`null` is in the list of values and is no case of the enum.',
    subject: 'Glaze',
    schemas: {
      Glaze: { type: ['string', 'null'], enum: ['sugar', 'chocolate', null] },
      GlazeHolder: object({ glaze: ref('Glaze') }, ['glaze'])
    }
  },
  {
    kind: 'model',
    id: 'enum-value-named-as-keyword',
    title: 'An enum has values that are keywords of a language',
    why: 'The case needs another name. Each language has its own words.',
    subject: 'Word',
    schemas: {
      Word: {
        type: 'string',
        enum: [
          'Self',
          'self',
          'end',
          'default',
          'class',
          'type',
          'None',
          'nil',
          'null',
          'true',
          'in',
          'new',
          'case',
          'func',
          'match',
          'init',
          'values',
          'name'
        ]
      }
    }
  },
  {
    kind: 'model',
    id: 'enum-value-equal-to-name-of-enum',
    title: 'An enum has a value that gives the name of the enum itself',
    why: 'A case named as its enum hides the enum, or does not compile.',
    subject: 'Icing',
    schemas: { Icing: { type: 'string', enum: ['icing', 'Icing', 'string', 'encoder', 'none'] } }
  },
  {
    kind: 'model',
    id: 'enum-values-clash-after-change-of-case',
    title: 'Two values of an enum give one case name',
    why: 'After the change of case, `in-oven` and `in_oven` are one name, and so are `hot` and `HOT`.',
    subject: 'OvenState',
    schemas: {
      OvenState: { type: 'string', enum: ['hot', 'HOT', 'Hot', 'in-oven', 'in_oven', 'inOven'] }
    }
  },
  {
    kind: 'model',
    id: 'enum-values-with-quotes-and-escapes',
    title: 'An enum has values with characters that code reads as code',
    why: 'The value is written into a string of the code: a quote, an apostrophe, a backslash, a `$`, a line break and a tab need an escape.',
    subject: 'Sign',
    schemas: {
      Sign: {
        type: 'string',
        enum: [
          'say "cake"',
          "baker's",
          'back\\slash',
          '$price',
          '${price}',
          'two\nlines',
          'a\ttab',
          '#{x}',
          '%s'
        ]
      }
    }
  },
  {
    kind: 'model',
    id: 'enum-values-true-false-null-as-strings',
    title: 'A string enum has the values `true`, `false` and `null`',
    why: 'The values are strings in the JSON, and a language can write its own `true`, `false` and `null` for them.',
    subject: 'Answer',
    schemas: { Answer: { type: 'string', enum: ['true', 'false', 'null', 'yes', 'no'] } }
  },
  {
    kind: 'model',
    id: 'very-long-enum-value',
    title: 'A string enum has a value of 300 characters',
    why: 'A name has a limit in some languages: an atom of Erlang holds 255 characters.',
    subject: 'Slogan',
    schemas: { Slogan: { type: 'string', enum: ['short', 'cake'.repeat(75)] } }
  },
  {
    kind: 'model',
    id: 'enum-with-only-null',
    title: 'A string enum that allows null has `null` as its only value',
    why: 'An enum with no string is no enum in the code.',
    subject: 'Nothing',
    schemas: {
      Nothing: { type: ['string', 'null'], enum: [null] },
      NothingHolder: object({ nothing: ref('Nothing') })
    }
  },
  {
    kind: 'model',
    id: 'integer-enum',
    title: 'An enum has integer values, one of them negative',
    why: 'A number cannot be the name of a case, and a minus sign is no part of a name.',
    subject: 'Shift',
    schemas: {
      Shift: { type: 'integer', enum: [-1, 0, 1, 10] },
      ShiftHolder: object({ shift: ref('Shift'), level: { type: 'integer', enum: [1, 2, 3] } })
    }
  },
  {
    kind: 'model',
    id: 'number-enum',
    title: 'An enum has number values with a fraction',
    why: 'A fraction cannot be the name of a case, and some languages have no enum of floats.',
    subject: 'Portion',
    schemas: { Portion: { type: 'number', enum: [0.25, 0.5, 1, 1.5] } }
  },
  {
    kind: 'model',
    id: 'boolean-enum',
    title: 'A property is a boolean enum of one value',
    why: 'Few languages can declare a boolean with one allowed value.',
    subject: 'Receipt',
    schemas: {
      Receipt: object(
        { paid: { type: 'boolean', enum: [true] }, refunded: { type: 'boolean', enum: [false] } },
        ['paid']
      )
    }
  },
  {
    kind: 'model',
    id: 'union-of-enum-and-wider-type',
    title: 'A property is a union of an enum and a wider type',
    why: 'An integer outside the enum is valid only as the wider type, so the order of the members must not decide the result.',
    subject: 'Tally',
    schemas: {
      Tally: object({
        count: { oneOf: [{ type: 'integer', enum: [0, 1] }, { type: 'number' }] },
        level: { anyOf: [{ type: 'string', enum: ['low', 'high'] }, text] }
      })
    }
  },
  {
    kind: 'model',
    id: 'inline-enum-of-one-value',
    title: 'A property is an inline enum of one value, with the name of its model',
    why: 'The inline enum needs a name beside a model of the same name.',
    subject: 'Voucher',
    schemas: {
      Voucher: object({ voucher: { type: 'string', enum: ['voucher'] }, kind: only('gift') }, [
        'voucher'
      ])
    }
  },

  // Inline types
  {
    kind: 'model',
    id: 'inline-object-in-inline-object',
    title: 'A property is an inline object with an inline object in it',
    why: 'Each level gets a name from its place, so the names grow and the document gives none of them.',
    subject: 'Invoice',
    schemas: {
      Invoice: object(
        {
          buyer: object(
            {
              name: text,
              address: object({ city: text, geo: object({ lat: { type: 'number' } }) })
            },
            ['name']
          )
        },
        ['buyer']
      )
    }
  },
  {
    kind: 'model',
    id: 'array-of-arrays',
    title: 'A property is an array of arrays of a reference',
    why: 'Each level of the array needs its own code to read and write.',
    subject: 'Tray',
    schemas: {
      Tray: object({ rows: { type: 'array', items: { type: 'array', items: ref('TraySlot') } } }),
      TraySlot: object({ cakeId: text })
    }
  },
  {
    kind: 'model',
    id: 'inline-object-name-close-to-component-name',
    title: 'A component has the name that an inline object of another component gets',
    why: 'The name made from the place of the inline object (`Transfer.amount`) is the name of a component of the document (`TransferAmount`).',
    subject: 'Transfer',
    schemas: {
      Transfer: object({ amount: object({ value: integer }), gift: object({ wrap: text }) }),
      TransferAmount: object({ cents: integer }),
      Transfer_amount: object({ pennies: integer }),
      Gift: object({ ribbon: text })
    }
  },
  {
    kind: 'model',
    id: 'inline-object-named-as-standard-type',
    title: 'Inline object properties have keys that give the name of a standard type',
    why: 'The inline type of `list` would get the name `List`, which is a type of the language.',
    subject: 'Basket',
    schemas: {
      Basket: object({
        list: object({ size: integer }),
        string: object({ length: integer }),
        object: object({ id: text }),
        map: object({ key: text })
      })
    }
  },

  // Recursion
  {
    kind: 'model',
    id: 'self-referencing-object',
    title: 'An object has a required property that refers to the object itself',
    why: 'A struct cannot hold itself in Go, Rust and Swift, so the reference must be a pointer, a `Box` or a value held outside it.',
    subject: 'Tier',
    schemas: {
      Tier: object(
        { name: text, below: ref('Tier'), above: { anyOf: [ref('Tier'), { type: 'null' }] } },
        ['name', 'above']
      )
    }
  },
  {
    kind: 'model',
    id: 'two-objects-that-hold-each-other',
    title: 'Two objects refer to each other',
    why: 'Neither can be declared first, and one of the two references must be held outside the value.',
    subject: 'Bakery',
    schemas: {
      Bakery: object({ owner: ref('BakeryOwner') }),
      BakeryOwner: object({ bakery: ref('Bakery') })
    }
  },
  {
    kind: 'model',
    id: 'array-component-of-itself',
    title: 'A component is an array whose items refer to the component itself',
    why: 'The component has no declaration in some languages, so it holds itself with no type to stop at.',
    subject: 'Nest',
    schemas: { Nest: { type: 'array', items: ref('Nest') } }
  },
  {
    kind: 'model',
    id: 'two-array-components-that-hold-each-other',
    title: 'Two array components refer to each other in their items',
    why: 'Neither has a declaration, so the chain of references does not end.',
    subject: 'Ring',
    schemas: {
      Ring: { type: 'array', items: ref('Chain') },
      Chain: { type: 'array', items: ref('Ring') }
    }
  },
  {
    kind: 'model',
    id: 'map-component-of-itself',
    title: 'A component is a map whose values refer to the component itself',
    why: 'A dictionary of itself has no declaration to stop at.',
    subject: 'Folders',
    schemas: { Folders: { type: 'object', additionalProperties: ref('Folders') } }
  },
  {
    kind: 'model',
    id: 'object-recursive-through-inline-object-and-map',
    title: 'An object holds itself through an inline object and through a map',
    why: 'The cycle goes through types that the document does not name.',
    subject: 'Cupboard',
    schemas: {
      Cupboard: object({
        inside: object({ parent: ref('Cupboard') }),
        byName: { type: 'object', additionalProperties: ref('Cupboard') }
      })
    }
  },
  {
    kind: 'model',
    id: 'union-recursive-through-member',
    title: 'A union has itself in one of its members',
    why: 'The union and the member refer to each other, so one of them must be held by reference.',
    subject: 'Recipe',
    schemas: {
      Recipe: { oneOf: [ref('RecipeStep'), ref('RecipeGroup')] },
      RecipeStep: object({ kind: only('step'), text }, ['kind', 'text']),
      RecipeGroup: object({ kind: only('group'), steps: { type: 'array', items: ref('Recipe') } }, [
        'kind',
        'steps'
      ])
    }
  },

  // Unions
  {
    kind: 'model',
    id: 'discriminator-with-mapping',
    title:
      'A discriminator has a mapping with two keys for one schema, and a value that is a bare name',
    why: 'The property is a plain string in each member, so only the mapping says which member a value is.',
    subject: 'Decor',
    schemas: {
      Decor: {
        oneOf: [ref('DecorCandle'), ref('DecorFlower')],
        discriminator: {
          propertyName: 'kind',
          mapping: {
            candle: '#/components/schemas/DecorCandle',
            light: '#/components/schemas/DecorCandle',
            flower: 'DecorFlower'
          }
        }
      },
      DecorCandle: object({ kind: text, count: integer }, ['kind']),
      DecorFlower: object({ kind: text, color: text }, ['kind'])
    }
  },
  {
    kind: 'model',
    id: 'discriminator-with-no-mapping',
    title: 'A discriminator has no mapping',
    why: 'The value of the property is the name of the schema, which is not the name of the type in each language.',
    subject: 'Filling',
    schemas: {
      Filling: {
        oneOf: [ref('FillingCream'), ref('FillingJam')],
        discriminator: { propertyName: 'fillingType' }
      },
      FillingCream: object({ fillingType: text, fat: integer }, ['fillingType']),
      FillingJam: object({ fillingType: text, fruit: text }, ['fillingType'])
    }
  },
  {
    kind: 'model',
    id: 'discriminated-union-with-inline-member',
    title: 'A union with a discriminator has a member that is an inline object',
    why: 'The inline member has a name that is in no JSON, so its value of the discriminator must come from its one allowed value.',
    subject: 'Figure',
    schemas: {
      Figure: {
        oneOf: [ref('FigureAnimal'), object({ kind: only('letter'), letter: text }, ['kind'])],
        discriminator: { propertyName: 'kind' }
      },
      FigureAnimal: object({ kind: only('animal'), animal: text }, ['kind'])
    }
  },
  {
    kind: 'model',
    id: 'union-of-scalars',
    title: 'A component and a property are a union of a string and an integer',
    why: 'The union has no class as a member, so it cannot be a set of classes.',
    subject: 'Choice',
    schemas: {
      Choice: stringOrInteger,
      ChoiceHolder: object({ choice: ref('Choice'), other: { anyOf: [text, { type: 'boolean' }] } })
    }
  },
  {
    kind: 'model',
    id: 'inline-union-with-mixed-members',
    title: 'A property is an inline union of a string, a number, an array and two inline objects',
    why: 'The union and each object member are types with no name from the document.',
    subject: 'Reading',
    schemas: {
      Reading: object({
        value: {
          anyOf: [
            text,
            { type: 'number' },
            { type: 'array', items: text },
            object({ celsius: { type: 'number' } }, ['celsius']),
            object({ fahrenheit: { type: 'number' } }, ['fahrenheit'])
          ]
        }
      })
    }
  },
  {
    kind: 'model',
    id: 'union-member-in-two-unions',
    title: 'One model is a member of two unions, with another discriminator in each',
    why: 'A sealed union owns its members, and a member cannot have two owners.',
    subject: 'Round',
    schemas: {
      Round: object({ shape: only('round'), form: only('round'), radius: integer }, [
        'shape',
        'form'
      ]),
      Square: object({ shape: only('square'), side: integer }, ['shape']),
      Heart: object({ form: only('heart'), width: integer }, ['form']),
      TinShape: {
        oneOf: [ref('Round'), ref('Square')],
        discriminator: { propertyName: 'shape' }
      },
      TinForm: { oneOf: [ref('Round'), ref('Heart')], discriminator: { propertyName: 'form' } }
    }
  },
  {
    kind: 'model',
    id: 'union-member-with-two-discriminator-values',
    title: 'A member of a union with a discriminator allows two values for that property',
    why: 'One member has two names in the JSON.',
    subject: 'Drink',
    schemas: {
      Drink: {
        oneOf: [ref('DrinkHot'), ref('DrinkCold')],
        discriminator: { propertyName: 'kind' }
      },
      DrinkHot: object({ kind: { type: 'string', enum: ['tea', 'coffee'] } }, ['kind']),
      DrinkCold: object({ kind: { type: 'string', enum: ['juice'] } }, ['kind'])
    }
  },
  {
    kind: 'model',
    id: 'union-members-share-each-discriminator-value',
    title:
      'Two members of a union refer to one enum for the discriminator, and there is no `mapping`',
    why: 'Each value of the discriminator is a value of both members, so the value does not say which member the JSON has.',
    subject: 'Bread',
    schemas: {
      Bread: {
        oneOf: [ref('BreadLoaf'), ref('BreadRoll')],
        discriminator: { propertyName: 'kind' }
      },
      BreadKind: { type: 'string', enum: ['white', 'rye'] },
      BreadLoaf: object({ kind: ref('BreadKind'), slices: integer }, ['kind', 'slices']),
      BreadRoll: object({ kind: ref('BreadKind'), seeds: text }, ['kind', 'seeds'])
    }
  },
  {
    kind: 'model',
    id: 'union-members-share-one-discriminator-value',
    title:
      'Two members of a union have their own enums for the discriminator, one value is in both, and there is no `mapping`',
    why: 'The value `cherry` does not say which member the JSON has, and each other value does.',
    subject: 'Jam',
    schemas: {
      Jam: {
        oneOf: [ref('JamJar'), ref('JamTube')],
        discriminator: { propertyName: 'kind' }
      },
      JamJar: object({ kind: { type: 'string', enum: ['apricot', 'cherry'] }, lid: text }, [
        'kind',
        'lid'
      ]),
      JamTube: object({ kind: { type: 'string', enum: ['cherry', 'plum'] }, length: integer }, [
        'kind',
        'length'
      ])
    }
  },
  {
    kind: 'model',
    id: 'inline-discriminated-union-property',
    title: 'A property is an inline union with a discriminator',
    why: 'The union has no component name.',
    subject: 'Platter',
    schemas: {
      Platter: object({
        item: {
          oneOf: [ref('PlatterCake'), ref('PlatterPie')],
          discriminator: { propertyName: 'kind' }
        }
      }),
      PlatterCake: object({ kind: only('cake') }, ['kind']),
      PlatterPie: object({ kind: only('pie') }, ['kind'])
    }
  },
  {
    kind: 'model',
    id: 'all-of-of-two-references',
    title: 'A component is an `allOf` of two references and an inline object',
    why: 'The type has the fields of three schemas, and some languages have no way to join types.',
    subject: 'GiftCake',
    schemas: {
      GiftCake: {
        allOf: [ref('GiftBase'), ref('GiftWrap'), object({ card: text }, ['card'])]
      },
      GiftBase: object({ name: text }, ['name']),
      GiftWrap: object({ paper: text })
    }
  },

  // Names of models
  {
    kind: 'model',
    id: 'model-named-as-class-of-client',
    title: 'Models have the names of classes that a hand-written client declares',
    why: 'The model and the type of the client get one name. Each client has its own names.',
    subject: 'Client',
    schemas: {
      Client: object({ name: text }),
      Service: object({ name: text }),
      Response: object({ status: integer }),
      Request: object({ url: text }),
      Config: object({ baseUrl: text }),
      ApiError: object({ message: text }),
      Configuration: object({ timeout: integer }),
      ClientHolder: object({
        client: ref('Client'),
        service: ref('Service'),
        response: ref('Response'),
        request: ref('Request'),
        config: ref('Config'),
        apiError: ref('ApiError'),
        configuration: ref('Configuration')
      })
    }
  },
  {
    kind: 'model',
    id: 'model-named-as-standard-type',
    title: 'Models have the names of types that generated code reads with no path',
    why: 'The model hides the type that the generated code needs. Each language has its own names.',
    subject: 'String',
    schemas: {
      String: object({ value: text }),
      List: object({ items: { type: 'array', items: text } }),
      Option: object({ label: text }),
      Object: object({ id: text }),
      Result: object({ ok: { type: 'boolean' } }),
      Error: object({ message: text }),
      Data: object({ bytes: text }),
      Time: object({ at: dateTime }),
      Date: object({ on: { type: 'string', format: 'date' } }),
      File: object({ path: text }),
      Map: object({ size: integer }),
      Any: object({ value: text }),
      Int: object({ value: integer }),
      Record: object({ id: text }),
      Promise: object({ by: dateTime }),
      Array: object({ length: integer }),
      Dict: object({ size: integer }),
      Set: object({ size: integer }),
      Type: object({ name: text }),
      Unit: object({ name: text }),
      StandardHolder: object({
        string: ref('String'),
        list: ref('List'),
        option: ref('Option'),
        object: ref('Object'),
        result: ref('Result'),
        error: ref('Error'),
        data: ref('Data'),
        time: ref('Time'),
        date: ref('Date'),
        file: ref('File'),
        map: ref('Map'),
        any: ref('Any'),
        int: ref('Int'),
        record: ref('Record'),
        promise: ref('Promise'),
        array: ref('Array'),
        dict: ref('Dict'),
        set: ref('Set'),
        type: ref('Type'),
        unit: ref('Unit'),
        name: text,
        at: dateTime,
        tags: { type: 'array', items: text }
      })
    }
  },
  {
    kind: 'model',
    id: 'model-named-as-library-or-generated-name',
    title: 'Models have the names of types of a library, or of what each generated file declares',
    why: 'The model hides that name: `JsonNode` of Jackson, `JsonSerializable` of PHP, `Value` of serde_json, `CodingKeys` of Swift, `BaseModel` of pydantic, `Encoder` and `Decoder` of circe, the traits `Show` and `Eq` of Blood, the modules `Models` and `Inline` of an SDK.',
    subject: 'JsonNode',
    schemas: {
      JsonNode: object({ id: text }),
      JsonSerializable: object({ id: text }),
      Value: object({ id: text }),
      CodingKeys: object({ id: text }),
      BaseModel: object({ id: text }),
      Encoder: object({ id: text }),
      Decoder: object({ id: text }),
      Models: object({ id: text }),
      Inline: object({ id: text }),
      Schema: object({ id: text }),
      Field: object({ id: text }),
      Show: object({ id: text }),
      Eq: object({ id: text }),
      LibraryHolder: object({
        jsonNode: ref('JsonNode'),
        jsonSerializable: ref('JsonSerializable'),
        value: ref('Value'),
        codingKeys: ref('CodingKeys'),
        baseModel: ref('BaseModel'),
        encoder: ref('Encoder'),
        decoder: ref('Decoder'),
        models: ref('Models'),
        inline: ref('Inline'),
        schema: ref('Schema'),
        field: ref('Field'),
        show: ref('Show'),
        eq: ref('Eq')
      })
    }
  },
  {
    kind: 'model',
    id: 'model-named-as-keyword',
    title: 'Models have the names of keywords',
    why: 'The type, or the module with its name, needs another name.',
    subject: 'list',
    schemas: {
      list: object({ id: text }),
      Mod: object({ id: text }),
      class: object({ id: text }),
      Self: object({ id: text }),
      default: object({ id: text }),
      KeywordHolder: object({
        list: ref('list'),
        mod: ref('Mod'),
        class: ref('class'),
        self: ref('Self'),
        default: ref('default')
      })
    }
  },
  {
    kind: 'model',
    id: 'model-name-not-a-type-name',
    title: 'Component keys are no type names as they are',
    why: 'The generator must make a type name, a file name and a module name from snake case, a leading digit, a hyphen and a dot.',
    subject: 'shipping_method',
    schemas: {
      shipping_method: object({ id: text }),
      '2fa-method': object({ id: text }),
      'HTTP-Response': object({ id: text }),
      'cake.box': object({ id: text }),
      SHOUTING_NAME: object({ id: text }),
      camelCase: object({ id: text }),
      NameHolder: object({
        shipping: ref('shipping_method'),
        twoFactor: ref('2fa-method'),
        http: ref('HTTP-Response'),
        box: ref('cake.box'),
        shouting: ref('SHOUTING_NAME'),
        camel: ref('camelCase')
      })
    }
  },
  {
    kind: 'model',
    id: 'model-names-clash-after-change-of-case',
    title: 'Two component keys give one type name',
    why: 'After the change of case, `cake_box` and `CakeBox` are one type name and one file name.',
    subject: 'cake_box',
    schemas: {
      cake_box: object({ a: text }),
      CakeBox: object({ b: text }),
      'cake-box': object({ c: text }),
      CakeBoxHolder: object({ one: ref('cake_box'), two: ref('CakeBox'), three: ref('cake-box') })
    }
  },
  {
    kind: 'model',
    id: 'description-read-as-code',
    title: 'Descriptions have text that a language reads as code in a comment',
    why: 'The description is written into a doc comment as it is: the end of a comment, a tag, HTML, a Unicode escape, a code block and a line with no indent.',
    subject: 'Commented',
    schemas: {
      Commented: {
        ...object({
          a: { type: 'string', description: 'Ends a comment: */ and starts one: /* and //.' },
          b: {
            type: 'string',
            description: 'A tag: @param x, {@link Y}, <b>bold</b> & a < b && c > d.'
          },
          c: {
            type: 'string',
            description: 'An escape: \\u0041, a backslash \\ and a quote """ and \'\'\'.'
          },
          d: {
            type: 'string',
            description:
              'Several lines.\nSecond line with no indent.\n\n    indented code\n\n```\ncode block\n```'
          },
          e: {
            type: 'string',
            description: 'Ruby: #{name}. PHP: $name. Erlang: ~p. Python: {name} %s.'
          }
        }),
        description: 'A model whose description has */ and {@code x} and <summary>.\nSecond line.'
      }
    }
  }
]

const operation = (tags: string[], rest: Part): Part => ({ tags, ...rest })

const operationPatterns: OperationPattern[] = [
  // Names of parameters
  {
    kind: 'operation',
    id: 'parameter-same-name-in-path-and-query',
    title: 'A path parameter and a query parameter have the same name',
    why: 'A method cannot have two arguments of one name, so one of them needs another name while both keep the name in the request.',
    path: '/names/same-in-path-and-query/{id}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [inPath('id'), query('id', text)],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-same-name-in-query-and-header',
    title: 'A query parameter, a header parameter and a cookie parameter have the same name',
    why: 'Three parameters named `token` in the request need three names in the method.',
    path: '/names/same-in-query-and-header',
    method: 'get',
    operation: operation(['names'], {
      parameters: [
        query('token', text),
        header('token', text),
        { name: 'token', in: 'cookie', schema: text }
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-name-equal-to-numbered-name',
    title: 'A parameter has the name that the second of two equal names gets',
    why: 'The number that a generator adds to make a name unique (`id_2`, `id2`) is the name of another parameter.',
    path: '/names/numbered/{id}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [inPath('id'), query('id', text), query('id_2', text), query('id2', text)],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameters-clash-after-change-of-case',
    title: 'Two parameters have names that give one name in the code',
    why: 'After the change of case, `cake-id` and `cake_id` are one argument name, and so are `X-Trace` and `x_trace`.',
    path: '/names/case/{cake-id}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [
        inPath('cake-id'),
        query('cake_id', text),
        query('cakeId', text),
        header('X-Trace', text),
        query('x_trace', text),
        query('sort-by', text),
        query('sort_by', text)
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'two-path-parameters-clash-after-change-of-case',
    title: 'A path has two parameters whose names give one name in the code',
    why: 'After the change of case, `cakeId` and `cake_id` are one argument name, and the path has a place for each of the two values.',
    path: '/names/path-case/{cakeId}/{cake_id}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [inPath('cakeId'), inPath('cake_id')],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-named-body',
    title: 'A parameter is named `body`, beside a request body',
    why: 'Each generated method has an argument or a variable named `body` for the request body.',
    path: '/names/body',
    method: 'post',
    operation: operation(['names'], {
      parameters: [query('body', text), query('requestBody', text), query('data', text)],
      requestBody: { required: true, ...json(object({ note: text })) },
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-named-as-keyword-or-built-in',
    title: 'Parameters are named as keywords and built-in names',
    why: 'The name cannot be an argument name as it is. Each language has its own words.',
    path: '/names/keywords/{type}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [
        inPath('type'),
        ...[
          'list',
          'in',
          'this',
          'class',
          'self',
          'default',
          'end',
          'func',
          'match',
          'object',
          'from',
          'for',
          'range',
          'filter',
          'format',
          'id',
          'new',
          'var',
          'val',
          'when'
        ].map(name => query(name, text))
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-named-as-local-of-generated-method',
    title: 'Parameters have the names of what a generated method reads itself',
    why: 'The argument hides the name that the method body needs: `json` in Go, `request` in Java and C#, `response` in Ruby, `client` and `url` in many.',
    path: '/names/locals/{json}',
    method: 'get',
    operation: operation(['names'], {
      parameters: [
        inPath('json'),
        ...[
          'request',
          'response',
          'client',
          'url',
          'path',
          'query',
          'headers',
          'params',
          'options',
          'result',
          'ctx',
          'err',
          'http',
          'uri',
          'method',
          'config'
        ].map(name => query(name, text))
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-name-not-an-identifier',
    title: 'Parameter names have a hyphen, brackets, a dot, a `$` or a leading digit',
    why: 'The name in the request is no name that code can have, so the method needs another name and must still send the first one.',
    path: '/names/symbols/{cake-id}/parts/{part_id}',
    method: 'patch',
    operation: operation(['names'], {
      parameters: [
        inPath('cake-id'),
        inPath('part_id'),
        query('box.size', text),
        query('dry-run', { type: 'boolean' }),
        query('page[size]', integer),
        query('page[number]', integer),
        query('2nd', text),
        query('$filter', text),
        header('X-Tenant', text),
        header('If-Match', text)
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'required-parameter-after-optional',
    title: 'A required parameter comes after one that can be absent',
    why: 'Many languages want the required arguments of a method first, so the order of the method is not the order of the document.',
    path: '/names/order',
    method: 'get',
    operation: operation(['names'], {
      parameters: [
        query('optionalFirst', text),
        query('requiredSecond', text, { required: true }),
        query('optionalThird', integer),
        header('X-Required-Last', text)
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-description-with-several-lines',
    title: 'A parameter and an operation have a description with a line break',
    why: 'A second line with no indent is a warning or an error in the doc comment of some languages.',
    path: '/names/descriptions',
    method: 'get',
    operation: operation(['names'], {
      description: 'First line.\nSecond line with */ and <b>.\n\n- a list\n- of two',
      parameters: [
        {
          ...query('ratio', { type: 'number' }),
          description: 'First line.\nSecond line with no indent.'
        }
      ],
      responses: done
    })
  },

  // Tags and paths
  {
    kind: 'operation',
    id: 'tag-named-as-member-of-client',
    title: 'Tags have the names of members of a hand-written client',
    why: 'The service of the tag gets a name that the client has: `request`, `client`, `services`, `config`, `http`.',
    path: '/tags/members',
    method: 'get',
    operation: operation(['request'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'tag-named-as-member-of-client-in-second-tag',
    title: 'An operation has two tags, each the name of a member of a client',
    why: 'A generator that makes a service for each tag writes the method in two services, or must choose one.',
    path: '/tags/members',
    method: 'post',
    operation: operation(['client', 'services'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'tag-named-as-keyword',
    title: 'A tag is a keyword',
    why: 'The service, its file and its module get a name that the language keeps.',
    path: '/tags/keyword',
    method: 'get',
    operation: operation(['default'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'tag-not-an-identifier',
    title: 'A tag has a hyphen and a space',
    why: 'The tag gives the name of a service class, and a class name can have neither.',
    path: '/tags/symbols',
    method: 'get',
    operation: operation(['cake-shop status'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'tags-clash-after-change-of-case',
    title: 'Two tags give one service name',
    why: 'After the change of case, `gift_cards` and `GiftCards` are one class and one file.',
    path: '/tags/case',
    method: 'get',
    operation: operation(['gift_cards'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'tags-clash-after-change-of-case-second',
    title: 'The second of two tags that give one service name',
    why: 'Its operation must be in the same service as the first, or in one with another name.',
    path: '/tags/case',
    method: 'post',
    operation: operation(['GiftCards'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'operation-with-no-tag',
    title: 'An operation has no tag',
    why: 'A generator that makes a service for each tag needs a default service for it.',
    path: '/tags/none',
    method: 'get',
    operation: { responses: done }
  },
  {
    kind: 'operation',
    id: 'head-operation',
    title: 'A path has a HEAD operation',
    why: 'A response to HEAD has no body, and some clients have no method for it.',
    path: '/paths/head',
    method: 'head',
    operation: operation(['paths'], { responses: { '200': { description: 'It is there.' } } })
  },
  {
    kind: 'operation',
    id: 'path-segment-with-no-letter',
    title: 'The first segment of a path has no letter and no digit',
    why: 'The segment gives no name for a resource, a function or a file.',
    path: '/-/ping',
    method: 'get',
    operation: { tags: ['paths'], responses: done }
  },
  {
    kind: 'operation',
    id: 'paths-give-one-name',
    title: 'Two paths give one name for an operation',
    why: 'A name from the method and the path is the same for `/gift-cards` and `/gift_cards`.',
    path: '/paths/gift-cards',
    method: 'get',
    operation: operation(['paths'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'paths-give-one-name-second',
    title: 'The second of two paths that give one name for an operation',
    why: 'Its function needs another name than the first.',
    path: '/paths/gift_cards',
    method: 'get',
    operation: operation(['paths'], { responses: done })
  },
  {
    kind: 'operation',
    id: 'path-with-file-extension-and-two-parameters-in-one-segment',
    title: 'A path segment has two parameters and a file extension',
    why: 'The template is not one name for each segment: the method must fill `{from}-{to}.json`.',
    path: '/paths/ranges/{from}-{to}.json',
    method: 'get',
    operation: operation(['paths'], {
      parameters: [inPath('from', integer), inPath('to', integer)],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'path-with-asterisk',
    title: 'The literal part of a path has a `*`',
    why: 'Some HTTP libraries read `*` in a path as a wildcard, or refuse it. In a name from the path, it is no character of a name.',
    path: '/paths/cakes*',
    method: 'get',
    operation: operation(['paths'], { responses: done })
  },

  // Responses
  {
    kind: 'operation',
    id: 'two-success-responses-one-with-no-body',
    title: 'A success response with JSON, and a second success response with no body',
    why: 'The result of the method can be a value or nothing.',
    path: '/responses/both',
    method: 'get',
    operation: operation(['responses'], {
      responses: { ...ok(ref('ResponseCake')), '204': { description: 'Nothing new.' } }
    }),
    schemas: { ResponseCake: object({ name: text }, ['name']) }
  },
  {
    kind: 'operation',
    id: 'lowest-success-status-has-no-body',
    title: 'The lowest success status has no body, and a higher one has a body',
    why: 'A generator that reads only the first success response gives the method no result.',
    path: '/responses/lowest-empty',
    method: 'put',
    operation: operation(['responses'], {
      responses: {
        '200': { description: 'No change.' },
        '202': { description: 'Accepted.', ...json(object({ jobId: text }, ['jobId'])) }
      }
    })
  },
  {
    kind: 'operation',
    id: 'two-success-responses-with-two-schemas',
    title: 'Two success statuses have two schemas',
    why: 'The result of the method is a union of two models, by status.',
    path: '/responses/two-schemas',
    method: 'post',
    operation: operation(['responses'], {
      responses: {
        '200': { description: 'It was there.', ...json(ref('ResponseOld')) },
        '201': { description: 'It is new.', ...json(ref('ResponseNew')) }
      }
    }),
    schemas: {
      ResponseOld: object({ updatedAt: dateTime }),
      ResponseNew: object({ createdAt: dateTime })
    }
  },
  {
    kind: 'operation',
    id: 'success-range-2xx',
    title: 'A success response is given as the range `2XX`',
    why: 'The key is no status number, so a generator must read the range as a success response.',
    path: '/responses/range',
    method: 'get',
    operation: operation(['responses'], {
      responses: {
        '2XX': { description: 'Any success.', ...json(object({ ok: { type: 'boolean' } })) }
      }
    })
  },
  {
    kind: 'operation',
    id: 'success-status-beside-range-2xx',
    title: 'A status with a body, beside the range `2XX` with none',
    why: 'The generator must choose which of the two gives the type of the result.',
    path: '/responses/range-empty',
    method: 'get',
    operation: operation(['responses'], {
      responses: {
        '200': { description: 'The value.', ...json(object({ value: text })) },
        '2XX': { description: 'Another success.' }
      }
    })
  },
  {
    kind: 'operation',
    id: 'default-response-only',
    title: 'The only response is `default`, with a body',
    why: 'There is no status to read the success type from.',
    path: '/responses/default',
    method: 'get',
    operation: operation(['responses'], {
      responses: { default: { description: 'Each status.', ...json(object({ message: text })) } }
    })
  },
  {
    kind: 'operation',
    id: 'default-response-with-no-content',
    title: 'A success status, and a `default` response with no content',
    why: '`default` stands for each failure and has no body to give a type.',
    path: '/responses/default-other',
    method: 'get',
    operation: operation(['responses'], {
      responses: { ...ok(object({ value: text })), default: { description: 'A failure.' } }
    })
  },
  {
    kind: 'operation',
    id: 'response-array-of-strings',
    title: 'A response is an inline array of strings',
    why: 'The response is no model, so the method returns a list type with no class.',
    path: '/responses/strings',
    method: 'get',
    operation: operation(['responses'], { responses: ok({ type: 'array', items: text }) })
  },
  {
    kind: 'operation',
    id: 'response-is-a-scalar',
    title: 'Responses are a plain integer, a string, a boolean and a number',
    why: 'The response is no class, so there is nothing to build from the JSON.',
    path: '/responses/integer',
    method: 'get',
    operation: operation(['responses'], { responses: ok(integer) })
  },
  {
    kind: 'operation',
    id: 'response-is-a-boolean',
    title: 'A response is a plain boolean',
    why: 'The body is the JSON `true` or `false`, which some clients read as no body.',
    path: '/responses/boolean',
    method: 'get',
    operation: operation(['responses'], { responses: ok({ type: 'boolean' }) })
  },
  {
    kind: 'operation',
    id: 'response-is-a-map',
    title: 'A response is an inline map of a reference',
    why: 'The response is a map and no class.',
    path: '/responses/map',
    method: 'get',
    operation: operation(['responses'], {
      responses: ok({ type: 'object', additionalProperties: ref('ResponseMapValue') })
    }),
    schemas: { ResponseMapValue: object({ count: integer }) }
  },
  {
    kind: 'operation',
    id: 'response-nullable-reference',
    title: 'A response is a reference or null',
    why: 'The result of the method is a model or null.',
    path: '/responses/nullable-reference',
    method: 'get',
    operation: operation(['responses'], {
      responses: ok({ anyOf: [ref('ResponseLatest'), { type: 'null' }] })
    }),
    schemas: { ResponseLatest: object({ at: dateTime }) }
  },
  {
    kind: 'operation',
    id: 'response-any-value',
    title: 'A response has the empty schema',
    why: 'The response can be any JSON value, so it has no type.',
    path: '/responses/any',
    method: 'post',
    operation: operation(['responses'], { responses: ok({}) })
  },
  {
    kind: 'operation',
    id: 'response-date-time',
    title: 'A response is a string with the format `date-time`',
    why: 'The JSON value is a string, and the method returns a time.',
    path: '/responses/date-time',
    method: 'get',
    operation: operation(['responses'], { responses: ok(dateTime) })
  },
  {
    kind: 'operation',
    id: 'response-inline-union',
    title: 'A response is an inline union of a string and an integer',
    why: 'The response is a union with no name.',
    path: '/responses/union',
    method: 'get',
    operation: operation(['responses'], { responses: ok(stringOrInteger) })
  },
  {
    kind: 'operation',
    id: 'response-nullable-string',
    title: 'A response is a string that can be null',
    why: 'The body can be the JSON `null`, which is not the same as no body.',
    path: '/responses/nullable-string',
    method: 'get',
    operation: operation(['responses'], { responses: ok({ type: ['string', 'null'] }) })
  },
  {
    kind: 'operation',
    id: 'response-nullable-integer-enum',
    title: 'A response is an inline integer enum that can be null',
    why: 'An inline enum that can be null has no component to name it, and its values are no strings.',
    path: '/responses/nullable-enum',
    method: 'get',
    operation: operation(['responses'], {
      responses: ok({ type: ['integer', 'null'], enum: [1, 2, null] })
    })
  },
  {
    kind: 'operation',
    id: 'shared-response-component-with-inline-object',
    title: 'Two operations in two tags refer to one response component with an inline object',
    why: 'The inline object needs one type that two services read.',
    path: '/responses/shared-a',
    method: 'get',
    operation: operation(['responses'], {
      responses: { '200': { $ref: '#/components/responses/SharedPage' } }
    }),
    document: {
      paths: {
        '/responses/shared-b': {
          get: {
            operationId: 'sharedResponseSecond',
            description: 'The second operation that refers to the response.',
            tags: ['bodies'],
            responses: { '200': { $ref: '#/components/responses/SharedPage' } }
          }
        }
      },
      components: {
        responses: {
          SharedPage: {
            description: 'A page.',
            ...json(object({ items: { type: 'array', items: text }, next: text }, ['items']))
          }
        }
      }
    }
  },
  {
    kind: 'operation',
    id: 'inline-object-response',
    title: 'A response is an inline object with a property that refers to a component',
    why: 'The response has no component name, and the inline type must still read a model.',
    path: '/responses/inline',
    method: 'get',
    operation: operation(['responses'], {
      responses: ok(object({ cake: ref('ResponseInlineCake'), count: integer }, ['cake']))
    }),
    schemas: { ResponseInlineCake: object({ name: text }) }
  },
  {
    kind: 'operation',
    id: 'json-response-of-another-media-type',
    title:
      'Responses have the media types `application/problem+json` and `application/vnd.cake.v1+json`',
    why: 'They are JSON under another name, so a generator that looks for `application/json` finds no response type.',
    path: '/responses/media-type',
    method: 'get',
    operation: operation(['responses'], {
      responses: {
        '200': {
          description: 'The cake.',
          content: { 'application/vnd.cake.v1+json': { schema: object({ name: text }) } }
        },
        '400': {
          description: 'A problem.',
          content: { 'application/problem+json': { schema: object({ title: text }) } }
        }
      }
    })
  },
  {
    kind: 'operation',
    id: 'two-media-types-in-one-response',
    title: 'One response has JSON and plain text',
    why: 'The method has one result type, and the response has two forms.',
    path: '/responses/two-media-types',
    method: 'get',
    operation: operation(['responses'], {
      responses: {
        '200': {
          description: 'The note.',
          content: {
            'application/json': { schema: object({ note: text }) },
            'text/plain': { schema: text }
          }
        }
      }
    })
  },
  {
    kind: 'operation',
    id: 'text-response',
    title: 'A success response is plain text',
    why: 'The body is no JSON, so the method must not parse it.',
    path: '/responses/text',
    method: 'get',
    operation: operation(['responses'], {
      responses: {
        '200': { description: 'The text.', content: { 'text/plain': { schema: text } } }
      }
    })
  },

  {
    kind: 'operation',
    id: 'response-204-with-body',
    title: 'A `204` response has content',
    why: 'A `204` has no body, so the method must not read one.',
    path: '/responses/no-content-with-body',
    method: 'delete',
    operation: operation(['responses'], {
      responses: { '204': { description: 'Done.', ...json(object({ note: text })) } }
    })
  },
  {
    kind: 'operation',
    id: 'informational-status-response',
    title: 'An operation declares a `100` response',
    why: 'It is a status that a client never gets as the result of a request.',
    path: '/responses/informational',
    method: 'get',
    operation: operation(['responses'], {
      responses: { '100': { description: 'Go on.' }, '200': { description: 'Done.' } }
    })
  },

  // Bodies
  {
    kind: 'operation',
    id: 'inline-object-body',
    title: 'A request body is an inline object that reads a component',
    why: 'The body has no component name, so the generator must make a name.',
    path: '/bodies/inline',
    method: 'post',
    operation: operation(['bodies'], {
      requestBody: {
        required: true,
        ...json(object({ name: text, box: ref('BodyBox') }, ['name']))
      },
      responses: done
    }),
    schemas: { BodyBox: object({ size: integer }) }
  },
  {
    kind: 'operation',
    id: 'json-body-of-another-media-type',
    title: 'A request body has the media type `application/merge-patch+json`',
    why: 'It is JSON under another name, so a generator that looks for `application/json` finds no body, and the request must send this media type.',
    path: '/bodies/merge-patch',
    method: 'patch',
    operation: operation(['bodies'], {
      requestBody: {
        required: true,
        content: { 'application/merge-patch+json': { schema: ref('BodyPatch') } }
      },
      responses: done
    }),
    schemas: { BodyPatch: object({ name: text }) }
  },
  {
    kind: 'operation',
    id: 'json-media-type-with-parameter',
    title: 'A request body has the media type `application/json; charset=utf-8`',
    why: 'The key is JSON with a parameter, and an exact match on `application/json` does not find it.',
    path: '/bodies/charset',
    method: 'post',
    operation: operation(['bodies'], {
      requestBody: {
        required: true,
        content: { 'application/json; charset=utf-8': { schema: object({ name: text }) } }
      },
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'two-media-types-in-one-body',
    title: 'A request body has JSON and a form',
    why: 'The method has one body argument, and the request has two forms.',
    path: '/bodies/two-media-types',
    method: 'post',
    operation: operation(['bodies'], {
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: ref('BodyNote') },
          'application/x-www-form-urlencoded': { schema: ref('BodyNote') }
        }
      },
      responses: done
    }),
    schemas: { BodyNote: object({ note: text }) }
  },
  {
    kind: 'operation',
    id: 'optional-body',
    title: 'A request body is not required',
    why: 'The method must be able to send a request with no body and no `Content-Type`.',
    path: '/bodies/optional',
    method: 'post',
    operation: operation(['bodies'], {
      requestBody: json(object({ note: text })),
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'array-body',
    title: 'A request body is a JSON array of a reference',
    why: 'The body is no object, so it is no model.',
    path: '/bodies/array',
    method: 'put',
    operation: operation(['bodies'], {
      requestBody: { required: true, ...json({ type: 'array', items: ref('BodyItem') }) },
      responses: done
    }),
    schemas: { BodyItem: object({ id: text }) }
  },
  {
    kind: 'operation',
    id: 'scalar-body',
    title: 'A request body is a JSON string',
    why: 'The method must send the string as JSON, with its quotes.',
    path: '/bodies/scalar',
    method: 'put',
    operation: operation(['bodies'], {
      requestBody: { required: true, ...json(text) },
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'required-body-that-can-be-null',
    title: 'A required request body is a reference or null',
    why: 'The body is required, and its value can be the JSON `null`.',
    path: '/bodies/nullable',
    method: 'put',
    operation: operation(['bodies'], {
      requestBody: {
        required: true,
        ...json({ anyOf: [ref('BodyNullable'), { type: 'null' }] })
      },
      responses: done
    }),
    schemas: { BodyNullable: object({ id: text }) }
  },
  {
    kind: 'operation',
    id: 'body-is-discriminated-union',
    title: 'A request body refers to a union with a discriminator',
    why: 'The method must write the member with its value of the discriminator.',
    path: '/bodies/union',
    method: 'post',
    operation: operation(['bodies'], {
      requestBody: { required: true, ...json(ref('BodyShape')) },
      responses: ok(ref('BodyShape'))
    }),
    schemas: {
      BodyShape: {
        oneOf: [ref('BodyCircle'), ref('BodySquare')],
        discriminator: { propertyName: 'kind' }
      },
      BodyCircle: object({ kind: only('circle'), radius: integer }, ['kind']),
      BodySquare: object({ kind: only('square'), side: integer }, ['kind'])
    }
  },
  {
    kind: 'operation',
    id: 'body-on-delete',
    title: 'A DELETE operation has a request body',
    why: 'Some clients send no body with DELETE.',
    path: '/bodies/delete',
    method: 'delete',
    operation: operation(['bodies'], {
      requestBody: { required: true, ...json(object({ reason: text })) },
      responses: done
    })
  },

  // The text of a value in a request
  {
    kind: 'operation',
    id: 'date-time-in-path',
    title: 'A path parameter is a date-time',
    why: 'The text of the value in the request is not the text that the language gives a time, and `:` and `+` need an escape in a path.',
    path: '/wire/date-time/{at}',
    method: 'get',
    operation: operation(['wire'], { parameters: [inPath('at', dateTime)], responses: done })
  },
  {
    kind: 'operation',
    id: 'date-time-in-query',
    title: 'A query parameter is a date-time, and one is a date',
    why: 'The text of the value in the request is not the text that the language gives a time, and a date has no time.',
    path: '/wire/date-time',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        query('since', dateTime),
        query('on', { type: 'string', format: 'date' }),
        header('X-Since', dateTime)
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'array-in-path',
    title: 'A path parameter is an array',
    why: 'The items must be joined into one path segment, with commas.',
    path: '/wire/array/{ids}',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [inPath('ids', { type: 'array', items: text })],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'array-in-header',
    title: 'A header parameter is an array, and a query parameter is an array of integers',
    why: 'The items of the header must be joined into one value, and each integer needs its text.',
    path: '/wire/array',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        header('X-Trace', { type: 'array', items: text }),
        query('counts', { type: 'array', items: integer }),
        query('piped', { type: 'array', items: text }, { style: 'pipeDelimited', explode: false }),
        query('spaced', { type: 'array', items: text }, { style: 'spaceDelimited', explode: false })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'union-in-path',
    title: 'A path parameter and a query parameter are a union of a string and an integer',
    why: 'The value has two types, and each has its own text in a request.',
    path: '/wire/union/{ref}',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [inPath('ref', stringOrInteger), query('created', stringOrInteger)],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'number-in-path-and-query',
    title: 'Parameters in the path and the query are numbers',
    why: 'A large number must have no exponent in the request, and `0.1` as a 32-bit float is not `0.1` as a 64-bit float.',
    path: '/wire/number/{n}',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        inPath('n', { type: 'number' }),
        query('since', { type: 'number' }),
        query('ratio', { type: 'number', format: 'float' }),
        query('big', { type: 'integer', format: 'int64' })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'object-in-query',
    title: 'A query parameter is an object with properties, and one is a map',
    why: 'The request has one pair for each property, and a map is one pair for each key.',
    path: '/wire/object',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        query('filter', object({ flavor: text, vegan: { type: 'boolean' } })),
        query('meta', { type: 'object', additionalProperties: text }),
        query('deep', object({ min: integer, max: integer }), {
          style: 'deepObject',
          explode: true
        })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'object-in-header',
    title: 'A header parameter is an object, and one is a map',
    why: 'A header has no pairs, so the value needs one text for the whole object.',
    path: '/wire/object-header',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        header('X-Obj', object({ a: text, b: integer })),
        header('X-Labels', { type: 'object', additionalProperties: text })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'array-of-objects-in-query',
    title: 'A query parameter is an array of objects',
    why: 'The query has no plain form for it.',
    path: '/wire/objects',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        query('filters', { type: 'array', items: object({ field: text, value: text }) })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'inline-enum-in-query',
    title: 'A query parameter is an inline string enum',
    why: 'The enum has no component name, and the method must send its value and not the name of the case.',
    path: '/wire/enum',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        query('order', { type: 'string', enum: ['created-at', 'updated-at', 'name'] }),
        query('orders', { type: 'array', items: { type: 'string', enum: ['asc', 'desc'] } })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'integer-enum-parameter',
    title: 'A parameter in the path and one in the query are inline integer enums',
    why: 'The values are numbers, which cannot be the names of cases.',
    path: '/wire/integer-enum/{level}',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        inPath('level', { type: 'integer', enum: [1, 2, 3] }),
        query('page', { type: 'integer', enum: [10, 20, 50] })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'boolean-enum-parameter',
    title: 'A parameter in the query and one in a header are boolean enums of one value',
    why: 'A boolean enum is a boolean with one allowed value, which few languages can declare.',
    path: '/wire/boolean-enum',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [
        query('deleted', { type: 'boolean', enum: [false] }),
        header('X-Dry-Run', { type: 'boolean', enum: [true] })
      ],
      responses: done
    })
  },
  {
    kind: 'operation',
    id: 'parameter-refers-to-parameter-component',
    title: 'Two operations refer to one parameter component',
    why: 'The parameter is declared once, and each method needs its argument.',
    path: '/wire/shared-parameter',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [{ $ref: '#/components/parameters/SharedLimit' }],
      responses: done
    }),
    document: {
      paths: {
        '/wire/shared-parameter': {
          post: {
            operationId: 'sharedParameterSecond',
            description: 'The second operation that refers to the parameter.',
            tags: ['wire'],
            parameters: [{ $ref: '#/components/parameters/SharedLimit' }],
            responses: done
          }
        }
      },
      components: { parameters: { SharedLimit: query('limit', integer) } }
    }
  },
  {
    kind: 'operation',
    id: 'parameter-with-content',
    title: 'A query parameter has `content` with JSON, and no `schema`',
    why: 'The value of the parameter is the JSON text of an object.',
    path: '/wire/content',
    method: 'get',
    operation: operation(['wire'], {
      parameters: [{ name: 'filter', in: 'query', ...json(object({ flavor: text })) }],
      responses: done
    })
  }
]

/** Each pattern of Cake Shop Names, the model patterns first. */
export const patterns: Pattern[] = [...modelPatterns, ...operationPatterns]

/** A pattern of the gathered fixtures that Cake Shop Main already has. */
export type PatternInMain = {
  /** The name of the pattern in the list of the gathered fixtures. */
  id: string
  /** Where Cake Shop Main has it. */
  where: string
}

/**
 * The patterns of the gathered fixtures that are not in Names, because Cake Shop
 * Main has them. A plain part of OpenAPI that Skmtc supports is in Main.
 */
export const patternsInMain: PatternInMain[] = [
  { id: 'map-property', where: '`nutrition` of `Cake`' },
  { id: 'optional-nullable-property', where: '`retiredAt` of `Cake`' },
  { id: 'inline-enum-property', where: '`currency` of `Money`' },
  { id: 'inline-object-property', where: '`address` of `Shipping`' },
  { id: 'array-of-inline-objects-property', where: '`errors` of `Problem`' },
  { id: 'union-with-discriminator', where: '`Decoration`' },
  { id: 'union-of-references-with-no-discriminator', where: '`delivery` of `Order`' },
  { id: 'cookie-parameter', where: '`session` of `createOrder`' },
  { id: 'multipart-body-with-file', where: '`uploadCakePhoto`' },
  { id: 'response-with-no-content', where: '`deleteCake`' },
  { id: 'root-security-and-operation-that-removes-it', where: '`listCategories`' },
  { id: 'array-in-query', where: '`tags` of `listCakes`' },
  { id: 'boolean-in-query', where: '`vegan` of `listCakes`' },
  { id: 'enum-component-as-parameter', where: '`flavor` of `listCakes`' },
  { id: 'success-status-not-200', where: '`createCake`' },
  { id: 'octet-stream-response', where: '`getCakePhoto`' }
]

/** A pattern that is not valid OpenAPI in at least one of 3.0, 3.1 and 3.2. */
export type PatternNotValid = {
  /** The name of the pattern. */
  id: string
  /** The rule of `spectral:oas` that has a result for it, or the reason. */
  reason: string
}

/**
 * The patterns that are not in Names, because a document with one of them is
 * not valid. Names has only valid patterns. The path patterns are from the
 * review of the Blood generators, and the others are from the gathered
 * fixtures. Core reports no issue for the first three and for the path patterns.
 */
export const patternsNotValid: PatternNotValid[] = [
  { id: 'duplicate-enum-value', reason: 'The rule `duplicated-entry-in-enum`.' },
  { id: 'duplicate-parameter', reason: 'The rule `operation-parameters`.' },
  { id: 'undeclared-path-parameter', reason: 'The rule `path-params`.' },
  {
    id: 'model-name-with-no-ascii-letter',
    reason:
      'The rule `oas3-schema`: a component key has only ASCII letters, digits, `.`, `-` and `_`.'
  },
  {
    id: 'parameter-name-with-dot-in-path',
    reason: 'The rule `path-params`: the name in a path template cannot have a dot.'
  },
  {
    id: 'all-of-with-self-reference',
    reason:
      'It is an edge case of the list: an `allOf` that keeps a reference. Cake Shop Full has it.'
  },
  {
    id: 'path-with-question-mark',
    reason: 'The path template of OpenAPI 3.2 permits no `?`, `#` or space in a literal part.'
  },
  {
    id: 'path-with-hash',
    reason: 'The path template of OpenAPI 3.2 permits no `?`, `#` or space in a literal part.'
  },
  {
    id: 'path-with-space',
    reason: 'The path template of OpenAPI 3.2 permits no `?`, `#` or space in a literal part.'
  }
]
