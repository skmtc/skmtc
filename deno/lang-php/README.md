# @skmtc/lang-php

The PHP target-language layer for Skmtc generators. A generator that
imports its snippet base and its projection base from this package
writes PHP.

Renders: `'.php'`. Generated code needs PHP 8.2 or later.

**Status:** new in 0.2.0. Two generators in `skmtc-generators` use it:
`@skmtc/gen-php-dto` and `@skmtc/gen-php-guzzle`.

## What is in it

| Group | Exports |
|---|---|
| The language seam | `php`, `PhpSnippet`, `PhpFile`, `PhpImport`, `PhpIdentifier`, `PhpDefinition`, `register`, `defineAndRegister` |
| Projection bases | `toPhpModelProjectionBase`, `toPhpOasOperationProjectionBase`, `toPhpIndexBase` |
| Identifier kinds | `createClass`, `createEnum`, `createInterface`, `createTrait`, `createMethod`, `finalReadonlyClass` |
| Producers of declarations | `PhpUse`, `PhpAlias`, `PhpClassValue`, `PhpConstructor`, `PhpMethod`, `PhpFunctionValue`, `PhpMethodSet`, `PhpParameter`, `PhpEnumValue`, `PhpEnumCase`, `PhpBlock`, `PhpIndented`, `PhpCommaLines`, `PhpNullable`, `PhpDocBlock`, `PhpDocLines`, `PhpDocText`, `PhpDocTag`, `PhpDocParam`, `PhpDocList`, `PhpDocMap` |
| Producers of code | `PhpCall`, `PhpNew`, `PhpStaticCall`, `PhpMethodCall`, `PhpArguments`, `PhpNamedArgument`, `PhpArray`, `PhpArrayEntry`, `PhpSpread`, `PhpReturn`, `PhpVariable`, `PhpPropertyAccess`, `PhpArrayAccess`, `PhpString`, `PhpOrNull`, `PhpWhenSet`, `PhpIsNotNull`, `PhpObjectCast`, `PhpMatch`, `PhpMatchArm`, `PhpThrow`, `PhpArrowFunction`, `PhpPathFormat`, `PhpPathLiteral` |
| Names and literals | `PhpName`, `PhpClassName`, `PhpNameScope`, `PhpVariableNames`, `PhpCaseNames`, `toNamespace`, `phpKeywords`, `phpReservedTypeNames` |

Each module has an export path of its own. Import a module by that path:

```ts
import { PhpSnippet } from '@skmtc/lang-php/PhpSnippet'
import { PhpCommaLines } from '@skmtc/lang-php/PhpCommaLines'
```

## What PHP changes

- **A folder is a namespace.** PSR-4 gives one folder to a namespace
  prefix, and each folder below it is one more part of the namespace.
  `settings.packages` says which folder has which prefix:
  `{ "rootPath": "src", "moduleName": "Acme\\Shop" }` puts
  `@/src/Model/Order.php` in `Acme\Shop\Model`.
- **A file in no package gets its namespace from its folders.** They are
  the folders below `basePath`. A file at the top is in the global
  namespace.
- **A `use` line names a class.** `register` takes the full names of
  classes: `imports: ['JsonException', 'GuzzleHttp\\Client']`. The
  code then names a class by its short name.
- **A class of the same namespace needs no `use` line.** The engine
  registers an import for each definition that a file refers to. For a
  definition in the same namespace, that import renders nothing.
- **One short name is one class in a file.** A `use` line can give the
  name of a class of the file's own namespace to another class. PHP
  reports nothing, and the code then reads the wrong class. So a file
  fails the run for such an import, and the message names both classes.
- **Only `toString()` writes target code.** Each producer stores its
  parts, and a string of the document stays text until it renders
  (`PhpString`).
- **The name of a file is the name of its class.** PSR-4 finds `Order` in
  `Order.php`. The engine adds `.generated` to each file name by default.
  A project that loads classes by PSR-4 sets `settings.generatedSuffix`
  to `""`. A project that loads them from a class map of Composer needs
  no change.
- **A method is a member of a class.** An Index is the class, and its
  members are definitions of the kind `method`. The Index gives its
  `definitions` to a `PhpMethodSet`, which renders each method inside the
  braces of the class.
- **PHP has no second name for a type.** The kinds of declaration at the
  top of a file are `class`, `interface`, `enum` and `trait`. A schema
  that is an array, a map or a scalar has no declaration. A generator
  writes its type at each place that refers to it.
- **`null` is the absent value.** PHP has no value for "not there". A
  property that is not in `required`, and one that can be `null`, are
  both nullable (`PhpNullable`).
- **A doc comment is above its declaration.** A definition reads the
  `description` field of its value, a `Maybe`, and writes it as a doc
  comment. The
  `tags` field of the value gives the lines below it (`@param`,
  `@return`, `@throws`). A doc comment also says what an `array` holds:
  `@var list<OrderItem>` (`PhpDocBlock`, `PhpDocTag`).
- **PHP reads the name of a class in any case.** A class cannot have the
  name of a keyword or of a type of PHP. `PhpName` gives such a class an
  underscore at its end (`List_`), as `nikic/php-parser` names its
  classes.
- **A PHP name cannot start with a digit.** `PhpName` puts `_` before
  such a name. Lower case letters after digits stay with the digits:
  `2nd line` gives `_2ndLine`.
- **A string of the document is in single quotes.** `PhpString`
  writes one, so PHP never reads a `$` of the document as a variable.
- **A generated file says so.** Each file starts with `<?php`, the line
  `// Code generated by Skmtc. DO NOT EDIT.` and
  `declare(strict_types=1);`.
- **No formatter runs.** A producer writes four spaces for each level, as
  PSR-12 does. A project runs its own formatter, such as
  `php-cs-fixer fix`, after `skmtc generate`.

The skill `skmtc-lang-php` in `docs/skills/` has the rules for a
generator author.
