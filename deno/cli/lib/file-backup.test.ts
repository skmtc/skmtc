import { assertEquals } from '@std/assert/equals'
import { assertRejects } from '@std/assert/rejects'
import { assertStringIncludes } from '@std/assert/string-includes'
import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { FileBackup } from '@/lib/file-backup.ts'

const withTempDir = async (fn: (directory: string) => Promise<void>) => {
  const directory = await Deno.makeTempDir({ prefix: 'file-backup-test-' })
  try {
    await fn(directory)
  } finally {
    await Deno.remove(directory, { recursive: true })
  }
}

Deno.test('FileBackup - restores a file and a folder, and deletes what was not there', async () => {
  await withTempDir(async directory => {
    const file = join(directory, 'deno.json')
    const folder = join(directory, 'gen-a')
    const newFolder = join(directory, 'gen-b')
    await Deno.writeTextFile(file, 'before')
    await Deno.mkdir(folder)
    await Deno.writeTextFile(join(folder, 'mine.ts'), 'mine')

    const backup = new FileBackup()
    // A command that names a generator twice gives its folder twice.
    await backup.save([file, folder, folder, newFolder])
    await Deno.writeTextFile(file, 'after')
    await Deno.remove(folder, { recursive: true })
    await Deno.mkdir(newFolder)
    await backup.restore(new Error('build failed'))
    await backup.dispose()

    assertEquals(await Deno.readTextFile(file), 'before')
    assertEquals(await Deno.readTextFile(join(folder, 'mine.ts')), 'mine')
    assertEquals(await exists(newFolder), false)
  })
})

Deno.test({
  name: 'FileBackup - saves a folder that holds a relative link',
  // Windows needs a privilege to make a link.
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withTempDir(async directory => {
      const folder = join(directory, 'gen-a')
      await Deno.mkdir(folder)
      await Deno.writeTextFile(join(directory, 'shared.ts'), 'shared')
      await Deno.symlink('../shared.ts', join(folder, 'shared.ts'))

      const backup = new FileBackup()
      await backup.save([folder])
      await Deno.remove(folder, { recursive: true })
      await backup.restore(new Error('build failed'))
      await backup.dispose()

      assertEquals(await Deno.readLink(join(folder, 'shared.ts')), '../shared.ts')
      assertEquals(await Deno.readTextFile(join(folder, 'shared.ts')), 'shared')
    })
})

Deno.test({
  name: 'FileBackup - restores a linked file: its target, and the link',
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withTempDir(async directory => {
      const target = join(directory, 'real.json')
      const written = join(directory, 'written.json')
      const replaced = join(directory, 'replaced.json')
      await Deno.writeTextFile(target, 'before')
      await Deno.symlink('real.json', written)
      await Deno.symlink('real.json', replaced)

      const backup = new FileBackup()
      await backup.save([written, replaced])
      await Deno.writeTextFile(written, 'after')
      await Deno.remove(replaced)
      await Deno.writeTextFile(replaced, 'a file now')
      await backup.restore(new Error('build failed'))
      await backup.dispose()

      assertEquals(await Deno.readTextFile(target), 'before')
      assertEquals(await Deno.readLink(written), 'real.json')
      assertEquals(await Deno.readLink(replaced), 'real.json')
    })
})

Deno.test('FileBackup - a path that cannot be restored does not stop the others', async () => {
  await withTempDir(async directory => {
    const lost = join(directory, 'lost', 'worker.ts')
    const folder = join(directory, 'gen-a')
    const names = Array.from({ length: 500 }, (_value, index) => `file-${index}.ts`)
    await Deno.mkdir(join(directory, 'lost'))
    await Deno.writeTextFile(lost, 'worker')
    await Deno.mkdir(folder)
    await Promise.all(names.map(name => Deno.writeTextFile(join(folder, name), name)))

    const backup = new FileBackup()
    await backup.save([lost, folder])
    await Deno.remove(join(directory, 'lost'), { recursive: true })
    await Deno.remove(folder, { recursive: true })
    const error = await assertRejects(
      () => backup.restore(new Error('build failed')),
      Error,
      lost
    )

    // Read at once: nothing may still be copying when the error is thrown.
    const restored = Array.from(Deno.readDirSync(folder), ({ name }) => name)
    assertEquals(restored.sort(), names.toSorted())
    // The only other thing there is the folder: no copy is left beside it.
    assertEquals(
      Array.from(Deno.readDirSync(directory), ({ name }) => name),
      ['gen-a']
    )

    const copyPath = error.message.match(/^ {2}(.+) is .*worker\.ts$/m)?.[1] ?? ''
    await Deno.remove(join(copyPath, '..'), { recursive: true })
  })
})

Deno.test('FileBackup - a restore that fails says why the command failed, and keeps the copies', async () => {
  await withTempDir(async directory => {
    const parent = join(directory, 'project')
    const file = join(parent, 'deno.json')
    await Deno.mkdir(parent)
    await Deno.writeTextFile(file, 'before')

    const backup = new FileBackup()
    await backup.save([file])
    // With no folder to put it in, the file cannot be restored.
    await Deno.remove(parent, { recursive: true })

    const error = await assertRejects(
      () => backup.restore(new Error('the bundle failed')),
      Error,
      'the bundle failed'
    )
    await backup.dispose()

    assertStringIncludes(error.message, "could not put these of the project's files back")
    assertStringIncludes(error.message, `  ${file}: `)
    const copyPath = error.message.match(/^ {2}(.+) is .*deno\.json$/m)?.[1] ?? ''
    assertEquals(await Deno.readTextFile(copyPath), 'before')
    await Deno.remove(join(copyPath, '..'), { recursive: true })
  })
})
