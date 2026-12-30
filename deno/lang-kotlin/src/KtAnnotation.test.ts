import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { GenerateContext, OasDocument } from '@skmtc/core'
import type { GenerateContextType } from '@skmtc/core'
import { nothing, Present } from '@skmtc/core/Nothing'
import * as log from 'jsr:@std/log@0.224/logger'
import { assertEquals } from '@std/assert/equals'
import { assertInstanceOf } from '@std/assert/instance-of'
import { assertStringIncludes } from '@std/assert/string-includes'
import { KtAnnotation } from './KtAnnotation.ts'
import { KtFile } from './KtFile.ts'

const toGenerateContext = (): GenerateContextType => {
  return new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings: undefined,
    logger: new log.Logger('test', 'ERROR'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: () => ({})
  })
}

Deno.test('an annotation with a packageName self-registers its import (registering leaf)', () => {
  const context = toGenerateContext()
  const destinationPath = normalizeWorkspacePath('@/com/example/api/User.generated.kt')

  const annotation = new KtAnnotation({
    context,
    name: 'Serializable',
    target: nothing,
    packageName: new Present('kotlinx.serialization'),
    destinationPath
  })

  assertEquals(`${annotation}`, '@Serializable')

  const file = context.getFile(destinationPath)
  assertInstanceOf(file, KtFile)
  assertStringIncludes(file.toString(), 'import kotlinx.serialization.Serializable')
})

Deno.test('a same-package annotation registers harmlessly — KtFile suppresses at render', () => {
  const context = toGenerateContext()
  const destinationPath = normalizeWorkspacePath('@/com/example/api/User.generated.kt')

  new KtAnnotation({
    context,
    name: 'LocalMarker',
    target: nothing,
    packageName: new Present('com.example.api'),
    destinationPath
  })

  const file = context.getFile(destinationPath)
  assertInstanceOf(file, KtFile)
  assertEquals(file.toString().includes('import com.example.api.LocalMarker'), false)
})

Deno.test('an annotation without a packageName renders only (default-scope annotations)', () => {
  const context = toGenerateContext()

  const annotation = new KtAnnotation({
    context,
    name: 'Deprecated',
    target: nothing,
    packageName: nothing,
    args: ['"use v2"'],
    destinationPath: normalizeWorkspacePath('@/com/example/api/User.generated.kt')
  })

  assertEquals(`${annotation}`, '@Deprecated("use v2")')
  assertEquals(context.inspectedFiles.size, 0)
})

Deno.test('a use-site target renders as @target:Name; the import stays the bare symbol', () => {
  const context = toGenerateContext()
  const destinationPath = normalizeWorkspacePath('@/com/example/api/User.generated.kt')

  const annotation = new KtAnnotation({
    context,
    name: 'JsonAnySetter',
    target: new Present('field'),
    packageName: new Present('com.fasterxml.jackson.annotation'),
    destinationPath
  })

  assertEquals(`${annotation}`, '@field:JsonAnySetter')

  const file = context.getFile(destinationPath)
  assertInstanceOf(file, KtFile)
  assertStringIncludes(file.toString(), 'import com.fasterxml.jackson.annotation.JsonAnySetter')
})

Deno.test('a use-site target composes with args', () => {
  const context = toGenerateContext()

  const annotation = new KtAnnotation({
    context,
    name: 'Suppress',
    target: new Present('file'),
    packageName: nothing,
    args: ['"unused"'],
    destinationPath: normalizeWorkspacePath('@/com/example/api/User.generated.kt')
  })

  assertEquals(`${annotation}`, '@file:Suppress("unused")')
})
