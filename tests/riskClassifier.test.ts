import { describe, expect, it } from 'vitest';
import {
  classifyComputerUseAction,
  normalizeShortcut,
  validateOpenAppTarget
} from '../electron/windows/riskClassifier';

describe('riskClassifier', () => {
  it('classifies Level 1 safe actions for direct execution', () => {
    expect(classifyComputerUseAction({ action: 'screenshot', args: {} })).toEqual({ level: 1 });
    expect(classifyComputerUseAction({ action: 'inspect_ui', args: {} })).toEqual({ level: 1 });
    expect(classifyComputerUseAction({ action: 'type_text', args: { text: 'olá' } })).toEqual({
      level: 1
    });
    expect(classifyComputerUseAction({ action: 'press_enter', args: {} })).toEqual({ level: 1 });
    expect(classifyComputerUseAction({ action: 'scroll', args: { deltaY: -120 } })).toEqual({
      level: 1
    });
    expect(
      classifyComputerUseAction({
        action: 'click',
        args: { x: 100, y: 200 },
        uiaElement: { name: 'Pesquisar', controlType: 'ControlType.Button' }
      })
    ).toEqual({ level: 1 });
    expect(
      classifyComputerUseAction({
        action: 'double_click',
        args: { x: 100, y: 200 },
        uiaElement: null
      })
    ).toEqual({ level: 1 });
  });

  it('requires Level 2 ConfirmationRequest for destructive/system shortcuts and blocks Ctrl+Alt+Del', () => {
    for (const shortcut of ['Alt+F4', 'ctrl+w', 'Delete', 'del', 'Win+R', 'meta+r']) {
      const result = classifyComputerUseAction({
        action: 'press_hotkey',
        args: { shortcut }
      });
      expect(result.level).toBe(2);
      if (result.level === 2) {
        expect(result.shortcut).toBe(normalizeShortcut(shortcut));
      }
    }

    for (const blocked of ['Ctrl+Alt+Del', 'ctrl+alt+delete', 'Control+Alt+Del']) {
      const result = classifyComputerUseAction({
        action: 'press_hotkey',
        args: { shortcut: blocked }
      });
      expect(result.level).toBe('blocked');
      if (result.level === 'blocked') {
        expect(result.code).toBe('ACTION_BLOCKED');
      }
    }
  });

  it('requires Level 2 ConfirmationRequest for clicks on sensitive UIA element labels', () => {
    const sensitiveLabels = [
      'Excluir arquivo',
      'Delete',
      'Enviar e-mail',
      'Send',
      'Comprar agora',
      'Pay $19',
      'Confirmar pedido',
      'Confirm',
      'Desinstalar programa',
      'Formatar disco'
    ];

    for (const label of sensitiveLabels) {
      const result = classifyComputerUseAction({
        action: 'click',
        args: { x: 50, y: 60 },
        uiaElement: { name: label, controlType: 'ControlType.Button' }
      });
      expect(result.level).toBe(2);
      if (result.level === 2) {
        expect(result.targetLabel).toBe(label);
      }
    }
  });

  it('validates open_app targets safely without shell injection and requires Level 2 confirmation', () => {
    const safeNotepad = classifyComputerUseAction({
      action: 'open_app',
      args: { target: 'notepad' }
    });
    expect(safeNotepad.level).toBe(2);

    const safeExe = classifyComputerUseAction({
      action: 'open_app',
      args: { target: 'C:\\Windows\\System32\\notepad.exe' }
    });
    expect(safeExe.level).toBe(2);

    const unsafeTargets = [
      'cmd /c calc',
      'cmd.exe /c whoami',
      'notepad && calc',
      'notepad; rm -rf /',
      'notepad | clip',
      'powershell -c "Get-Process"',
      '$(whoami)',
      'calc\nwhoami',
      ''
    ];

    for (const target of unsafeTargets) {
      expect(validateOpenAppTarget(target).valid).toBe(false);
      const result = classifyComputerUseAction({
        action: 'open_app',
        args: { target }
      });
      expect(result.level).toBe('blocked');
    }
  });
});
