import { UiohookKey, type UiohookKeyboardEvent } from 'uiohook-napi';
import type { GlobalHotkeyDiagnostic } from '../diagnostics/DiagnosticsService';
import type { AppSettings } from '../store/settingsSchema';

export type HotkeysConfig = AppSettings['hotkeys'];

export interface UiohookLike {
  on(event: 'keydown', listener: (e: UiohookKeyboardEvent) => void): unknown;
  on(event: 'keyup', listener: (e: UiohookKeyboardEvent) => void): unknown;
  off?(event: 'keydown' | 'keyup', listener: (e: UiohookKeyboardEvent) => void): unknown;
  removeListener?(event: 'keydown' | 'keyup', listener: (e: UiohookKeyboardEvent) => void): unknown;
  start(): void;
  stop(): void;
}

export interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  unregisterAll(): void;
}

export interface HotkeyManagerOptions {
  loadUiohook?: () => UiohookLike;
  globalShortcut?: GlobalShortcutLike;
  onPushToTalkDown?: () => void;
  onPushToTalkUp?: () => void;
  onToggleVoice?: () => void;
  onKillSwitch?: () => void;
}

interface ParsedAccelerator {
  keycode: number;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

const KEY_CODE_MAP: Record<string, number> = {
  backspace: UiohookKey.Backspace,
  tab: UiohookKey.Tab,
  enter: UiohookKey.Enter,
  return: UiohookKey.Enter,
  capslock: UiohookKey.CapsLock,
  esc: UiohookKey.Escape,
  escape: UiohookKey.Escape,
  space: UiohookKey.Space,
  pageup: UiohookKey.PageUp,
  pagedown: UiohookKey.PageDown,
  end: UiohookKey.End,
  home: UiohookKey.Home,
  left: UiohookKey.ArrowLeft,
  arrowleft: UiohookKey.ArrowLeft,
  up: UiohookKey.ArrowUp,
  arrowup: UiohookKey.ArrowUp,
  right: UiohookKey.ArrowRight,
  arrowright: UiohookKey.ArrowRight,
  down: UiohookKey.ArrowDown,
  arrowdown: UiohookKey.ArrowDown,
  insert: UiohookKey.Insert,
  delete: UiohookKey.Delete,
  del: UiohookKey.Delete,
  printscreen: UiohookKey.PrintScreen,
  scrolllock: UiohookKey.ScrollLock,
  numlock: UiohookKey.NumLock,
  '0': UiohookKey[0],
  '1': UiohookKey[1],
  '2': UiohookKey[2],
  '3': UiohookKey[3],
  '4': UiohookKey[4],
  '5': UiohookKey[5],
  '6': UiohookKey[6],
  '7': UiohookKey[7],
  '8': UiohookKey[8],
  '9': UiohookKey[9],
  a: UiohookKey.A,
  b: UiohookKey.B,
  c: UiohookKey.C,
  d: UiohookKey.D,
  e: UiohookKey.E,
  f: UiohookKey.F,
  g: UiohookKey.G,
  h: UiohookKey.H,
  i: UiohookKey.I,
  j: UiohookKey.J,
  k: UiohookKey.K,
  l: UiohookKey.L,
  m: UiohookKey.M,
  n: UiohookKey.N,
  o: UiohookKey.O,
  p: UiohookKey.P,
  q: UiohookKey.Q,
  r: UiohookKey.R,
  s: UiohookKey.S,
  t: UiohookKey.T,
  u: UiohookKey.U,
  v: UiohookKey.V,
  w: UiohookKey.W,
  x: UiohookKey.X,
  y: UiohookKey.Y,
  z: UiohookKey.Z,
  f1: UiohookKey.F1,
  f2: UiohookKey.F2,
  f3: UiohookKey.F3,
  f4: UiohookKey.F4,
  f5: UiohookKey.F5,
  f6: UiohookKey.F6,
  f7: UiohookKey.F7,
  f8: UiohookKey.F8,
  f9: UiohookKey.F9,
  f10: UiohookKey.F10,
  f11: UiohookKey.F11,
  f12: UiohookKey.F12,
  f13: UiohookKey.F13,
  f14: UiohookKey.F14,
  f15: UiohookKey.F15,
  f16: UiohookKey.F16,
  f17: UiohookKey.F17,
  f18: UiohookKey.F18,
  f19: UiohookKey.F19,
  f20: UiohookKey.F20,
  f21: UiohookKey.F21,
  f22: UiohookKey.F22,
  f23: UiohookKey.F23,
  f24: UiohookKey.F24
};

const CTRL_CODES = new Set<number>([UiohookKey.Ctrl, UiohookKey.CtrlRight]);
const SHIFT_CODES = new Set<number>([UiohookKey.Shift, UiohookKey.ShiftRight]);
const ALT_CODES = new Set<number>([UiohookKey.Alt, UiohookKey.AltRight]);
const META_CODES = new Set<number>([UiohookKey.Meta, UiohookKey.MetaRight]);

export function parseAccelerator(accelerator: string): ParsedAccelerator | null {
  const parts = accelerator
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length === 0) {
    return null;
  }

  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  let keycode: number | null = null;

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control' || part === 'commandorcontrol' || part === 'cmdorctrl') {
      ctrl = true;
    } else if (part === 'shift') {
      shift = true;
    } else if (part === 'alt' || part === 'option') {
      alt = true;
    } else if (part === 'meta' || part === 'super' || part === 'win' || part === 'command' || part === 'cmd') {
      meta = true;
    } else if (part in KEY_CODE_MAP) {
      keycode = KEY_CODE_MAP[part];
    } else {
      return null;
    }
  }

  if (keycode === null) {
    return null;
  }

  return { keycode, ctrl, shift, alt, meta };
}

function matchesAccelerator(event: UiohookKeyboardEvent, spec: ParsedAccelerator | null): boolean {
  if (!spec) {
    return false;
  }
  return (
    event.keycode === spec.keycode &&
    event.ctrlKey === spec.ctrl &&
    event.shiftKey === spec.shift &&
    event.altKey === spec.alt &&
    event.metaKey === spec.meta
  );
}

function defaultLoadUiohook(): UiohookLike {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('uiohook-napi') as { uIOhook?: UiohookLike };
  if (!mod?.uIOhook) {
    throw new Error('uIOhook export not found in uiohook-napi');
  }
  return mod.uIOhook;
}

/**
 * Manages global hotkeys for Push-to-Talk, Toggle Voice, and KillSwitch.
 * Uses `uiohook-napi` as primary engine (supporting keydown/keyup) and
 * degrades automatically to Electron `globalShortcut` (Toggle only) on failure.
 */
export class HotkeyManager {
  private readonly loadUiohook: () => UiohookLike;
  private readonly globalShortcut?: GlobalShortcutLike;
  private readonly onPushToTalkDown?: () => void;
  private readonly onPushToTalkUp?: () => void;
  private readonly onToggleVoice?: () => void;
  private readonly onKillSwitch?: () => void;

  private uiohook: UiohookLike | null = null;
  private mode: 'uninitialized' | 'uiohook' | 'fallback' = 'uninitialized';
  private hotkeys: HotkeysConfig = {
    pushToTalk: 'F9',
    toggleVoice: 'Ctrl+Shift+Space',
    killSwitch: 'Shift+Esc'
  };
  private pttSpec: ParsedAccelerator | null = null;
  private toggleSpec: ParsedAccelerator | null = null;
  private killSpec: ParsedAccelerator | null = null;

  private pttPressed = false;
  private registeredFallbackAccelerators: string[] = [];
  private diagnostic: GlobalHotkeyDiagnostic = {
    status: 'pending',
    engine: 'uninitialized',
    message: 'Aguardando inicialização do HotkeyManager (push_to_talk / toggle).'
  };

  private readonly handleKeyDown = (event: UiohookKeyboardEvent): void => {
    if (matchesAccelerator(event, this.pttSpec)) {
      if (!this.pttPressed) {
        this.pttPressed = true;
        this.onPushToTalkDown?.();
      }
      return;
    }

    if (matchesAccelerator(event, this.toggleSpec)) {
      this.onToggleVoice?.();
      return;
    }

    if (matchesAccelerator(event, this.killSpec)) {
      this.onKillSwitch?.();
    }
  };

  private readonly handleKeyUp = (event: UiohookKeyboardEvent): void => {
    if (!this.pttPressed || !this.pttSpec) {
      return;
    }

    const releasedMainKey = event.keycode === this.pttSpec.keycode;
    const releasedRequiredModifier =
      (this.pttSpec.ctrl && CTRL_CODES.has(event.keycode)) ||
      (this.pttSpec.shift && SHIFT_CODES.has(event.keycode)) ||
      (this.pttSpec.alt && ALT_CODES.has(event.keycode)) ||
      (this.pttSpec.meta && META_CODES.has(event.keycode));

    if (releasedMainKey || releasedRequiredModifier) {
      this.pttPressed = false;
      this.onPushToTalkUp?.();
    }
  };

  constructor(options: HotkeyManagerOptions = {}) {
    this.loadUiohook = options.loadUiohook ?? defaultLoadUiohook;
    this.globalShortcut = options.globalShortcut;
    this.onPushToTalkDown = options.onPushToTalkDown;
    this.onPushToTalkUp = options.onPushToTalkUp;
    this.onToggleVoice = options.onToggleVoice;
    this.onKillSwitch = options.onKillSwitch;
  }

  start(hotkeys: HotkeysConfig): void {
    this.stop();
    this.applyHotkeySpecs(hotkeys);

    try {
      const hook = this.loadUiohook();
      hook.on('keydown', this.handleKeyDown);
      hook.on('keyup', this.handleKeyUp);
      hook.start();

      this.uiohook = hook;
      this.mode = 'uiohook';
      this.diagnostic = {
        status: 'ready',
        engine: 'uiohook-napi',
        message: `Hook global ativo (Push-to-Talk: ${hotkeys.pushToTalk}, Toggle: ${hotkeys.toggleVoice}).`
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.uiohook = null;
      this.activateFallback(reason);
    }
  }

  updateHotkeys(hotkeys: HotkeysConfig): void {
    if (this.pttPressed) {
      this.pttPressed = false;
      this.onPushToTalkUp?.();
    }
    this.applyHotkeySpecs(hotkeys);

    if (this.mode === 'uiohook') {
      this.diagnostic = {
        status: 'ready',
        engine: 'uiohook-napi',
        message: `Hook global ativo (Push-to-Talk: ${hotkeys.pushToTalk}, Toggle: ${hotkeys.toggleVoice}).`
      };
    } else if (this.mode === 'fallback') {
      this.registerFallbackShortcuts();
      this.diagnostic = {
        status: 'fallback',
        engine: 'globalShortcut',
        message: `Modo degradado ativo via globalShortcut (Toggle: ${hotkeys.toggleVoice}). Push-to-Talk indisponível sem uiohook-napi.`
      };
    }
  }

  stop(): void {
    if (this.pttPressed) {
      this.pttPressed = false;
      this.onPushToTalkUp?.();
    }

    if (this.uiohook) {
      try {
        if (this.uiohook.off) {
          this.uiohook.off('keydown', this.handleKeyDown);
          this.uiohook.off('keyup', this.handleKeyUp);
        } else if (this.uiohook.removeListener) {
          this.uiohook.removeListener('keydown', this.handleKeyDown);
          this.uiohook.removeListener('keyup', this.handleKeyUp);
        }
        this.uiohook.stop();
      } catch {
        // Ignore cleanup errors on shutdown
      }
      this.uiohook = null;
    }

    this.unregisterFallbackShortcuts();
    this.mode = 'uninitialized';
  }

  getDiagnostic(): GlobalHotkeyDiagnostic {
    return { ...this.diagnostic };
  }

  private applyHotkeySpecs(hotkeys: HotkeysConfig): void {
    this.hotkeys = { ...hotkeys };
    this.pttSpec = parseAccelerator(hotkeys.pushToTalk);
    this.toggleSpec = parseAccelerator(hotkeys.toggleVoice);
    this.killSpec = parseAccelerator(hotkeys.killSwitch);
  }

  private activateFallback(reason: string): void {
    this.mode = 'fallback';
    this.registerFallbackShortcuts();
    this.diagnostic = {
      status: 'fallback',
      engine: 'globalShortcut',
      message: `Hook nativo uiohook-napi indisponível (${reason}). Modo degradado para globalShortcut (Toggle: ${this.hotkeys.toggleVoice}).`
    };
  }

  private registerFallbackShortcuts(): void {
    this.unregisterFallbackShortcuts();
    if (!this.globalShortcut) {
      return;
    }

    const candidates: Array<{ accelerator: string; handler?: () => void }> = [
      { accelerator: this.hotkeys.toggleVoice, handler: this.onToggleVoice },
      { accelerator: this.hotkeys.killSwitch, handler: this.onKillSwitch }
    ];

    for (const { accelerator, handler } of candidates) {
      if (!accelerator || !handler) {
        continue;
      }
      try {
        const ok = this.globalShortcut.register(accelerator, handler);
        if (ok) {
          this.registeredFallbackAccelerators.push(accelerator);
        }
      } catch {
        // Ignore invalid accelerator registration in fallback mode
      }
    }
  }

  private unregisterFallbackShortcuts(): void {
    if (!this.globalShortcut) {
      this.registeredFallbackAccelerators = [];
      return;
    }
    for (const acc of this.registeredFallbackAccelerators) {
      try {
        this.globalShortcut.unregister(acc);
      } catch {
        // Ignore unregister errors
      }
    }
    this.registeredFallbackAccelerators = [];
  }
}
