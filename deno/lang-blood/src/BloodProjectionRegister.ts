import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import type { BloodRegisterArgs } from '@/src/register.ts'

/** The methods of a Blood projection that add definitions to a file. */
export interface BloodProjectionRegister {
  /**
   * Register definitions in this projection's **own** export file
   * (`this.settings.exportPath`). For a different file use
   * {@link registerInto}.
   */
  register(args: BloodRegisterArgs): void
  /**
   * Register definitions in the file you name. {@link register}
   * always uses this projection's own export file.
   */
  registerInto(destinationPath: WorkspacePath, args: BloodRegisterArgs): void
}
