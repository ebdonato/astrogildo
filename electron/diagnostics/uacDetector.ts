import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

export const UacPrivilegeLevelSchema = z.enum(['standard', 'administrator', 'unknown']);
export type UacPrivilegeLevel = z.infer<typeof UacPrivilegeLevelSchema>;

export const UacDiagnosticSchema = z
  .object({
    level: UacPrivilegeLevelSchema,
    label: z.string(),
    uipiImpact: z.string()
  })
  .strict();

export type UacDiagnostic = z.infer<typeof UacDiagnosticSchema>;

export interface UacDetectorOptions {
  platform?: NodeJS.Platform;
  execCheck?: () => Promise<string>;
}

const POWERSHELL_ADMIN_CHECK =
  '[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)';

/**
 * Parses PowerShell boolean output from WindowsPrincipal.IsInRole(Administrator).
 */
export function parseUacElevationOutput(stdout: string): UacPrivilegeLevel {
  const normalized = stdout.trim().toLowerCase();
  if (normalized === 'true') {
    return 'administrator';
  }
  if (normalized === 'false') {
    return 'standard';
  }
  return 'unknown';
}

function buildUacDiagnostic(level: UacPrivilegeLevel): UacDiagnostic {
  if (level === 'administrator') {
    return {
      level,
      label: 'Administrador',
      uipiImpact:
        'Executando com privilégios elevados: o UIPI permite interagir com janelas administrativas no ComputerUseMode.'
    };
  }

  if (level === 'standard') {
    return {
      level,
      label: 'Usuário Padrão',
      uipiImpact:
        'Restrição UIPI ativa: interações com janelas elevadas (ex.: Gerenciador de Tarefas, CMD Admin) serão bloqueadas preventivamente com ElevatedWindowBlock.'
    };
  }

  return {
    level: 'unknown',
    label: 'Indeterminado',
    uipiImpact:
      'Não foi possível determinar o nível UAC. Por segurança, janelas elevadas podem acionar ElevatedWindowBlock.'
  };
}

async function runDefaultWindowsElevationCheck(): Promise<string> {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_ADMIN_CHECK],
    { timeout: 3000, windowsHide: true }
  );
  return stdout;
}

/**
 * Detects whether the current process is running as Standard User or Administrator on Windows.
 */
export async function detectUacPrivilege(
  options: UacDetectorOptions = {}
): Promise<UacDiagnostic> {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return buildUacDiagnostic('unknown');
  }

  try {
    const execCheck = options.execCheck ?? runDefaultWindowsElevationCheck;
    const output = await execCheck();
    return buildUacDiagnostic(parseUacElevationOutput(output));
  } catch {
    return buildUacDiagnostic('unknown');
  }
}
