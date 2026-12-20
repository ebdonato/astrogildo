import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushToTalkStateMachine } from '../electron/hotkeys/PushToTalkStateMachine';

describe('PushToTalkStateMachine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts idle and not transmitting', () => {
    const ptt = new PushToTalkStateMachine();
    expect(ptt.getState()).toBe('idle');
    expect(ptt.isTransmitting()).toBe(false);
  });

  it('transmits on press and waits 250ms tail after release before committing turn', () => {
    const onTransmitStart = vi.fn();
    const onCommitTurn = vi.fn();
    const ptt = new PushToTalkStateMachine({
      onTransmitStart,
      onCommitTurn
    });

    ptt.press();
    expect(ptt.getState()).toBe('pressed');
    expect(ptt.isTransmitting()).toBe(true);
    expect(onTransmitStart).toHaveBeenCalledTimes(1);
    expect(onCommitTurn).not.toHaveBeenCalled();

    // Repeated keydown while held must be idempotent
    ptt.press();
    expect(onTransmitStart).toHaveBeenCalledTimes(1);

    ptt.release();
    expect(ptt.getState()).toBe('tail');
    expect(ptt.isTransmitting()).toBe(true);
    expect(onCommitTurn).not.toHaveBeenCalled();

    // At 249ms, still transmitting in tail
    vi.advanceTimersByTime(249);
    expect(ptt.isTransmitting()).toBe(true);
    expect(onCommitTurn).not.toHaveBeenCalled();

    // At 250ms, tail completes and commits turn
    vi.advanceTimersByTime(1);
    expect(ptt.getState()).toBe('idle');
    expect(ptt.isTransmitting()).toBe(false);
    expect(onCommitTurn).toHaveBeenCalledTimes(1);
  });

  it('cancels pending 250ms tail commit if key is pressed again before tail expires', () => {
    const onTransmitStart = vi.fn();
    const onCommitTurn = vi.fn();
    const ptt = new PushToTalkStateMachine({
      onTransmitStart,
      onCommitTurn
    });

    ptt.press();
    ptt.release();
    vi.advanceTimersByTime(150);
    expect(ptt.getState()).toBe('tail');

    ptt.press();
    expect(ptt.getState()).toBe('pressed');
    expect(ptt.isTransmitting()).toBe(true);

    // Original 250ms mark passes without committing
    vi.advanceTimersByTime(200);
    expect(onCommitTurn).not.toHaveBeenCalled();
    expect(ptt.isTransmitting()).toBe(true);

    // Release again and let full 250ms tail elapse
    ptt.release();
    vi.advanceTimersByTime(250);
    expect(onCommitTurn).toHaveBeenCalledTimes(1);
    expect(ptt.getState()).toBe('idle');
  });

  it('ignores release when idle and cancels pending tail on reset without committing', () => {
    const onCommitTurn = vi.fn();
    const ptt = new PushToTalkStateMachine({ onCommitTurn });

    ptt.release();
    expect(ptt.getState()).toBe('idle');

    ptt.press();
    ptt.release();
    expect(ptt.getState()).toBe('tail');

    ptt.reset();
    expect(ptt.getState()).toBe('idle');
    expect(ptt.isTransmitting()).toBe(false);

    vi.advanceTimersByTime(500);
    expect(onCommitTurn).not.toHaveBeenCalled();
  });
});
