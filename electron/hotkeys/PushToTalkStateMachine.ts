export type PushToTalkState = 'idle' | 'pressed' | 'tail';

export const DEFAULT_PTT_TAIL_MS = 250;

export interface PushToTalkStateMachineOptions {
  tailMs?: number;
  onTransmitStart?: () => void;
  onCommitTurn?: () => void;
}

/**
 * Manages the Push-to-Talk microphone gating lifecycle, preserving a 250ms
 * audio tail after keyup before committing the turn to the realtime provider.
 */
export class PushToTalkStateMachine {
  private readonly tailMs: number;
  private readonly onTransmitStart?: () => void;
  private readonly onCommitTurn?: () => void;

  private state: PushToTalkState = 'idle';
  private tailTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: PushToTalkStateMachineOptions = {}) {
    this.tailMs = options.tailMs ?? DEFAULT_PTT_TAIL_MS;
    this.onTransmitStart = options.onTransmitStart;
    this.onCommitTurn = options.onCommitTurn;
  }

  getState(): PushToTalkState {
    return this.state;
  }

  isTransmitting(): boolean {
    return this.state === 'pressed' || this.state === 'tail';
  }

  press(): void {
    if (this.state === 'pressed') {
      return;
    }

    const wasTransmitting = this.isTransmitting();
    this.clearTailTimer();
    this.state = 'pressed';

    if (!wasTransmitting) {
      this.onTransmitStart?.();
    }
  }

  release(): void {
    if (this.state !== 'pressed') {
      return;
    }

    this.state = 'tail';
    this.clearTailTimer();
    this.tailTimer = setTimeout(() => {
      this.tailTimer = null;
      if (this.state === 'tail') {
        this.state = 'idle';
        this.onCommitTurn?.();
      }
    }, this.tailMs);
  }

  reset(): void {
    this.clearTailTimer();
    this.state = 'idle';
  }

  private clearTailTimer(): void {
    if (this.tailTimer !== null) {
      clearTimeout(this.tailTimer);
      this.tailTimer = null;
    }
  }
}
