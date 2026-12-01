# @skmtc/lang-python

The Python target-language layer for Skmtc generators. A generator that
imports its snippet base and its projection bases from this package
writes Python.

Renders: `'.py'`. Generated code targets Python 3.12 or later.

**Status:** published on JSR from 0.1.0. Two generators in
`skmtc-generators` use it: `@skmtc/gen-pydantic` and
`@skmtc/gen-httpx-pydantic`.

## What is in it

| Group | Exports |
|---|---|
| The language seam | `python`, `PySnippet`, `PyFile`, `PyImport`, `PyIdentifier`, `PyDefinition`, `register`, `defineAndRegister` |
| Projection bases | `toPyModelProjectionBase`, `toPyOasOperationProjectionBase`, `toPyOasOperationIndexBase` |
| Identifier kinds | `createClass`, `createTypeAlias`, `createVariable`, `createFunction` |
| Producers | `PyClassValue`, `PyFunctionValue`, `PyParameters`, `PyParameter`, `PyBody`, `PyIndented`, `PyDocstring`, `PyDecorators`, `PyList`, `PyCall`, `PyKeywordArgument`, `PyDict`, `PyDictEntry`, `PySubscript` |
| Names and literals | `PyNameScope`, `toInlineClassName`, `findInlineClass`, `snakeCase`, `sanitizeIdentifier`, `toStringLiteral`, `toModuleName`, `pyKeywords`, `isPyIdentifierName` |

## What Python changes

- **An export path is a module.** `@/petstore/types/pet.py` is imported
  from `@/petstore/resources/pets.py` as `from ..types.pet import Pet`.
  Each part of the path must be a Python identifier, so a project sets
  `settings.generatedSuffix` to `""`: Python reads the dot in
  `pet.generated.py` as a package.
- **Indentation is syntax.** A producer renders its lines from column 0.
  `PyBody` and `PyIndented` are the only code that writes indentation.
- **A cycle between two modules.** Two modules cannot import each other
  in their headers. A deferred import (`deferredImports` in the register
  arguments) renders below the definitions of the file.
- **A docstring and a decorator.** A docstring is the first statement of
  a body, so it is a part of the value. A decorator renders above the
  head, from the `decorators` field of the value.

The skill `docs/skills/skmtc-lang-python/SKILL.md` has the rules and the
pitfalls for a generator author.

## Not in it yet

- Multi-package output (`settings.packages`). Every import of a project
  file is relative, inside one package.
- A re-export, such as the names an `__init__.py` passes on.
- The standard library and third-party imports are in one group.
