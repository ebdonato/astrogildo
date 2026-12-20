import { z } from 'zod';

export const ConfirmationRequestSchema = z
  .object({
    id: z.string().min(1),
    action: z.string().min(1),
    summary: z.string().min(1),
    riskReason: z.string().min(1),
    targetLabel: z.string().optional(),
    shortcut: z.string().optional(),
    createdAt: z.string().min(1)
  })
  .strict();

export type ConfirmationRequest = z.infer<typeof ConfirmationRequestSchema>;

export const ConfirmationDecisionSchema = z.enum(['confirm', 'cancel']);
export type ConfirmationDecision = z.infer<typeof ConfirmationDecisionSchema>;

export interface UiaElementRef {
  name?: string | null;
  controlType?: string | null;
}

export interface RiskClassificationInput {
  action: string;
  args: Record<string, unknown>;
  uiaElement?: UiaElementRef | null;
}

export type RiskClassificationResult =
  | { level: 1 }
  | {
      level: 2;
      summary: string;
      riskReason: string;
      targetLabel?: string;
      shortcut?: string;
    }
  | {
      level: 'blocked';
      code: 'ACTION_BLOCKED' | 'UNSAFE_OPEN_APP';
      reason: string;
    };

const SHELL_METACHARS_REGEX = /[;&|><`$\(\)\r\n"']/;
const DISALLOWED_SHELL_INVOCATIONS =
  /^(?:cmd(?:\.exe)?|powershell(?:\.exe)?|pwsh(?:\.exe)?|wscript(?:\.exe)?|cscript(?:\.exe)?|mshta(?:\.exe)?)(?:\s|$)/i;

const LEVEL_1_ACTIONS = new Set([
  'screenshot',
  'inspect_ui',
  'type_text',
  'press_enter',
  'scroll'
]);

const DESTRUCTIVE_SHORTCUTS = new Set(['Alt+F4', 'Ctrl+W', 'Delete', 'Win+R']);

const SENSITIVE_UIA_KEYWORDS = [
  'excluir',
  'delete',
  'enviar',
  'send',
  'comprar',
  'pay',
  'confirmar',
  'confirm',
  'desinstalar',
  'formatar'
];

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Normalizes a keyboard shortcut string into canonical form (e.g., `Ctrl+Alt+Del`, `Win+R`).
 */
export function normalizeShortcut(rawShortcut: string): string {
  const parts = rawShortcut
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  const modifiers: string[] = [];
  let mainKey = '';

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control' || part === 'commandorcontrol' || part === 'cmdorctrl') {
      if (!modifiers.includes('Ctrl')) modifiers.push('Ctrl');
    } else if (part === 'alt' || part === 'option') {
      if (!modifiers.includes('Alt')) modifiers.push('Alt');
    } else if (part === 'shift') {
      if (!modifiers.includes('Shift')) modifiers.push('Shift');
    } else if (part === 'win' || part === 'meta' || part === 'super' || part === 'command' || part === 'cmd') {
      if (!modifiers.includes('Win')) modifiers.push('Win');
    } else if (part === 'del' || part === 'delete') {
      mainKey = 'Delete';
    } else if (/^f\d{1,2}$/.test(part)) {
      mainKey = part.toUpperCase();
    } else if (part.length === 1) {
      mainKey = part.toUpperCase();
    } else {
      mainKey = part.charAt(0).toUpperCase() + part.slice(1);
    }
  }

  return mainKey ? [...modifiers, mainKey].join('+') : modifiers.join('+');
}

/**
 * Validates an `open_app` target to ensure it never uses `cmd /c` or arbitrary shell strings.
 */
export function validateOpenAppTarget(
  rawTarget: unknown
): { valid: true; normalizedTarget: string } | { valid: false; reason: string } {
  if (typeof rawTarget !== 'string') {
    return { valid: false, reason: 'Alvo de open_app deve ser uma string não vazia.' };
  }

  const target = rawTarget.trim();
  if (!target || target.length > 260) {
    return { valid: false, reason: 'Alvo de open_app inválido ou vazio.' };
  }

  if (SHELL_METACHARS_REGEX.test(target) || target.includes('%')) {
    return {
      valid: false,
      reason: 'Alvo de open_app bloqueado por conter metacaracteres de shell.'
    };
  }

  if (DISALLOWED_SHELL_INVOCATIONS.test(target)) {
    return {
      valid: false,
      reason: 'Invocação direta de shell (cmd/powershell/script host) não é permitida em open_app.'
    };
  }

  if (/\.(?:exe|lnk|msc)\s+/i.test(target) || /\s+\/[a-z]/i.test(target)) {
    return {
      valid: false,
      reason: 'Argumentos arbitrários de linha de comando não são permitidos em open_app.'
    };
  }

  return { valid: true, normalizedTarget: target };
}

function findSensitiveUiaKeyword(uiaElement?: UiaElementRef | null): string | null {
  if (!uiaElement) {
    return null;
  }
  const combined = stripDiacritics(
    `${uiaElement.name ?? ''} ${uiaElement.controlType ?? ''}`.toLowerCase()
  );
  for (const keyword of SENSITIVE_UIA_KEYWORDS) {
    const pattern = new RegExp(`(^|[^a-z0-9])${keyword}([^a-z0-9]|$)`, 'i');
    if (pattern.test(combined)) {
      return keyword;
    }
  }
  return null;
}

/**
 * Classifies a `ComputerUseMode` action into Level 1 (direct execution),
 * Level 2 (`ConfirmationRequest`), or `blocked` (e.g. `Ctrl+Alt+Del` / unsafe `open_app`).
 */
export function classifyComputerUseAction(
  input: RiskClassificationInput
): RiskClassificationResult {
  const { action, args, uiaElement } = input;

  if (LEVEL_1_ACTIONS.has(action)) {
    return { level: 1 };
  }

  if (action === 'open_app') {
    const validation = validateOpenAppTarget(args.target);
    if (!validation.valid) {
      return {
        level: 'blocked',
        code: 'UNSAFE_OPEN_APP',
        reason: validation.reason
      };
    }
    return {
      level: 2,
      summary: `Abrir aplicativo: ${validation.normalizedTarget}`,
      riskReason: 'Abertura de aplicativo requer confirmação explícita (Nível 2).',
      targetLabel: validation.normalizedTarget
    };
  }

  if (action === 'press_hotkey') {
    const rawShortcut = typeof args.shortcut === 'string' ? args.shortcut : '';
    const normalized = normalizeShortcut(rawShortcut);

    if (normalized === 'Ctrl+Alt+Delete') {
      return {
        level: 'blocked',
        code: 'ACTION_BLOCKED',
        reason: 'O atalho Ctrl+Alt+Del é permanentemente bloqueado por segurança.'
      };
    }

    if (DESTRUCTIVE_SHORTCUTS.has(normalized)) {
      return {
        level: 2,
        summary: `Executar atalho sensível: ${normalized}`,
        riskReason: `O atalho ${normalized} pode fechar janelas, apagar itens ou abrir execução do sistema.`,
        shortcut: normalized
      };
    }

    return { level: 1 };
  }

  if (action === 'click' || action === 'double_click') {
    const matchedKeyword = findSensitiveUiaKeyword(uiaElement);
    if (matchedKeyword) {
      const label = uiaElement?.name?.trim() || matchedKeyword;
      return {
        level: 2,
        summary: `Clicar em "${label}"`,
        riskReason: `Elemento de interface sensível detectado (${matchedKeyword}).`,
        targetLabel: label
      };
    }
    return { level: 1 };
  }

  return { level: 1 };
}
