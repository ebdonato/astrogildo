import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { UiohookKey, type UiohookKeyboardEvent } from 'uiohook-napi';
import {
  HotkeyManager,
  type GlobalShortcutLike,
  type UiohookLike
} from '../electron/hotkeys/HotkeyManager';

class MockUiohook extends EventEmitter implements UiohookLike {
  public started = false;
  public stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }

  emitKeyDown(partial: Partial<UiohookKeyboardEvent> & { keycode: number }): void {
    this.emit('keydown', {
      type: 4,
      time: Date.now(),
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...partial
    });
  }

  emitKeyUp(partial: Partial<UiohookKeyboardEvent> & { keycode: number }): void {
    this.emit('keyup', {
      type: 5,
      time: Date.now(),
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...partial
    });
  }
}

class MockGlobalShortcut implements GlobalShortcutLike {
  public readonly registered = new Map<string, () => void>();
  public unregisterAllCalls = 0;

  register(accelerator: string, callback: () => void): boolean {
    this.registered.set(accelerator, callback);
    return true;
  }

  unregister(accelerator: string): void {
    this.registered.delete(accelerator);
  }

  unregisterAll(): void {
    this.unregisterAllCalls += 1;
    this.registered.clear();
  }

  trigger(accelerator: string): void {
    this.registered.get(accelerator)?.();
  }
}

describe('HotkeyManager', () => {
  it('binds default ABNT2-safe shortcuts (F9, Ctrl+Shift+Space, Shift+Esc) via uiohook-napi', () => {
    const uiohook = new MockUiohook();
    const onPushToTalkDown = vi.fn();
    const onPushToTalkUp = vi.fn();
    const onToggleVoice = vi.fn();
    const onKillSwitch = vi.fn();

    const manager = new HotkeyManager({
      loadUiohook: () => uiohook,
      onPushToTalkDown,
      onPushToTalkUp,
      onToggleVoice,
      onKillSwitch
    });

    manager.start({
      pushToTalk: 'F9',
      toggleVoice: 'Ctrl+Shift+Space',
      killSwitch: 'Shift+Esc'
    });

    expect(uiohook.started).toBe(true);
    expect(manager.getDiagnostic()).toMatchObject({
      status: 'ready',
      engine: 'uiohook-napi'
    });

    // F9 keydown + keyup
    uiohook.emitKeyDown({ keycode: UiohookKey.F9 });
    uiohook.emitKeyDown({ keycode: UiohookKey.F9 }); // repeat ignored
    expect(onPushToTalkDown).toHaveBeenCalledTimes(1);

    uiohook.emitKeyUp({ keycode: UiohookKey.F9 });
    expect(onPushToTalkUp).toHaveBeenCalledTimes(1);

    // Ctrl+Shift+Space
    uiohook.emitKeyDown({ keycode: UiohookKey.Space, ctrlKey: true, shiftKey: true });
    expect(onToggleVoice).toHaveBeenCalledTimes(1);

    // Shift+Esc
    uiohook.emitKeyDown({ keycode: UiohookKey.Escape, shiftKey: true });
    expect(onKillSwitch).toHaveBeenCalledTimes(1);

    manager.stop();
    expect(uiohook.stopped).toBe(true);
  });

  it('reconfigures shortcuts dynamically and releases PTT when modifier is released first', () => {
    const uiohook = new MockUiohook();
    const onPushToTalkDown = vi.fn();
    const onPushToTalkUp = vi.fn();

    const manager = new HotkeyManager({
      loadUiohook: () => uiohook,
      onPushToTalkDown,
      onPushToTalkUp
    });

    manager.start({
      pushToTalk: 'F9',
      toggleVoice: 'Ctrl+Shift+Space',
      killSwitch: 'Shift+Esc'
    });

    manager.updateHotkeys({
      pushToTalk: 'Ctrl+Space',
      toggleVoice: 'F10',
      killSwitch: 'Shift+Esc'
    });

    // Old F9 no longer triggers
    uiohook.emitKeyDown({ keycode: UiohookKey.F9 });
    expect(onPushToTalkDown).not.toHaveBeenCalled();

    // New Ctrl+Space triggers
    uiohook.emitKeyDown({ keycode: UiohookKey.Space, ctrlKey: true });
    expect(onPushToTalkDown).toHaveBeenCalledTimes(1);

    // Releasing Ctrl before Space still releases PTT
    uiohook.emitKeyUp({ keycode: UiohookKey.Ctrl });
    expect(onPushToTalkUp).toHaveBeenCalledTimes(1);
  });

  it('falls back to Electron globalShortcut (toggle only) when uiohook-napi fails to initialize', () => {
    const globalShortcut = new MockGlobalShortcut();
    const onToggleVoice = vi.fn();
    const onKillSwitch = vi.fn();

    const manager = new HotkeyManager({
      loadUiohook: () => {
        throw new Error('Native module failed to load');
      },
      globalShortcut,
      onToggleVoice,
      onKillSwitch
    });

    manager.start({
      pushToTalk: 'F9',
      toggleVoice: 'Ctrl+Shift+Space',
      killSwitch: 'Shift+Esc'
    });

    expect(manager.getDiagnostic()).toMatchObject({
      status: 'fallback',
      engine: 'globalShortcut'
    });
    expect(globalShortcut.registered.has('Ctrl+Shift+Space')).toBe(true);
    expect(globalShortcut.registered.has('Shift+Esc')).toBe(true);
    expect(globalShortcut.registered.has('F9')).toBe(false);

    globalShortcut.trigger('Ctrl+Shift+Space');
    expect(onToggleVoice).toHaveBeenCalledTimes(1);

    // Update hotkeys in fallback mode re-registers toggleVoice
    manager.updateHotkeys({
      pushToTalk: 'F9',
      toggleVoice: 'Ctrl+Alt+Space',
      killSwitch: 'Shift+Esc'
    });

    expect(globalShortcut.registered.has('Ctrl+Shift+Space')).toBe(false);
    expect(globalShortcut.registered.has('Ctrl+Alt+Space')).toBe(true);

    manager.stop();
    expect(globalShortcut.registered.size).toBe(0);
  });
});
