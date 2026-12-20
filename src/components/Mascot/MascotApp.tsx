import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionRuntimeState } from '../../../electron/realtime/RealtimeOrchestrator';
import type { ElevatedWindowBlockInfo } from '../../../electron/windows/ComputerUseBridge';
import type {
  ConfirmationDecision,
  ConfirmationRequest
} from '../../../electron/windows/riskClassifier';
import { Avatar, type AvatarState } from '../Avatar/Avatar';
import { ConfirmationCard } from '../ComputerUse/ConfirmationCard';

export interface MascotAppProps {
  confirmationSlot?: React.ReactNode;
}

export const MascotApp: React.FC<MascotAppProps> = ({ confirmationSlot = null }) => {
  const [avatarState, setAvatarState] = useState<AvatarState>('idle');
  const [avatarRms, setAvatarRms] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [badgeCount, setBadgeCount] = useState(0);
  const [computerUseEnabled, setComputerUseEnabled] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<ConfirmationRequest | null>(null);
  const [elevatedBlock, setElevatedBlock] = useState<ElevatedWindowBlockInfo | null>(null);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startPointerX: number;
    startPointerY: number;
    startWindowX: number;
    startWindowY: number;
  } | null>(null);

  useEffect(() => {
    const api = window.astrogildo;
    if (!api) {
      return;
    }

    let mounted = true;
    void api.session.getState().then((state: SessionRuntimeState) => {
      if (!mounted) return;
      setAvatarState(state.avatarState);
      setErrorMessage(state.errorMessage);
      setMuted(state.muted);
      setSessionActive(state.active);
    });

    const unsubState = api.session.onStateSync((state) => {
      setAvatarState(state.avatarState);
      setErrorMessage(state.errorMessage);
      setMuted(state.muted);
      setSessionActive(state.active);
    });

    const unsubAvatar = api.session.onAvatarState((next) => {
      setAvatarState(next);
    });

    const unsubAvatarRms = api.session.onAvatarRms?.((nextRms) => {
      setAvatarRms(nextRms);
    });

    const unsubBadge = api.window.onMascotBadge(({ count }) => {
      setBadgeCount(count);
    });

    void api.computerUse.getState().then((cu) => {
      if (!mounted) return;
      setComputerUseEnabled(cu.enabled);
    });

    const unsubComputerUse = api.computerUse.onStateChange((cu) => {
      setComputerUseEnabled(cu.enabled);
      if (!cu.enabled) {
        setPendingConfirmation(null);
      }
    });

    const unsubConfirmation = api.computerUse.onConfirmation((req) => {
      setPendingConfirmation(req);
    });

    const unsubElevatedBlock = api.computerUse.onElevatedBlock((info) => {
      setElevatedBlock(info);
    });

    return () => {
      mounted = false;
      unsubState();
      unsubAvatar();
      unsubAvatarRms?.();
      unsubBadge();
      unsubComputerUse();
      unsubConfirmation();
      unsubElevatedBlock();
    };
  }, []);

  const handleMouseEnterInteractive = useCallback(() => {
    void window.astrogildo?.window.mascotSetIgnoreMouse(false);
  }, []);

  const handleMouseLeaveInteractive = useCallback(() => {
    if (dragRef.current?.active) {
      return;
    }
    void window.astrogildo?.window.mascotSetIgnoreMouse(true);
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    // Ignore clicks originating from mini-control buttons
    if ((event.target as HTMLElement).closest('button')) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startPointerX: event.screenX,
      startPointerY: event.screenY,
      startWindowX: window.screenX,
      startWindowY: window.screenY
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active) {
      return;
    }
    const dx = event.screenX - drag.startPointerX;
    const dy = event.screenY - drag.startPointerY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      void window.astrogildo?.window.mascotMove({
        x: Math.round(drag.startWindowX + dx),
        y: Math.round(drag.startWindowY + dy),
        persist: false
      });
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active) {
      return;
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (drag.moved) {
      const dx = event.screenX - drag.startPointerX;
      const dy = event.screenY - drag.startPointerY;
      void window.astrogildo?.window.mascotMove({
        x: Math.round(drag.startWindowX + dx),
        y: Math.round(drag.startWindowY + dy),
        persist: true
      });
    } else {
      void window.astrogildo?.window.showMain();
    }
  };

  const handleToggleMute = async () => {
    await window.astrogildo?.voice.setMuted(!muted);
  };

  const handleShowMain = async () => {
    await window.astrogildo?.window.showMain();
  };

  const handleRespondConfirmation = async (
    requestId: string,
    decision: ConfirmationDecision
  ) => {
    await window.astrogildo?.computerUse.respondConfirmation(requestId, decision);
    setPendingConfirmation(null);
  };

  const handleKillSwitch = async () => {
    await window.astrogildo?.computerUse.kill();
    setPendingConfirmation(null);
    setComputerUseEnabled(false);
  };

  const resolvedConfirmationSlot =
    confirmationSlot ??
    (pendingConfirmation ? (
      <ConfirmationCard
        request={pendingConfirmation}
        compact
        onRespond={(id, decision) => void handleRespondConfirmation(id, decision)}
      />
    ) : elevatedBlock ? (
      <div
        className="confirmation-popover-compact"
        role="alert"
        data-testid="mascot-elevated-block-notice"
      >
        <div className="confirmation-header">
          <strong>Janela elevada (UIPI)</strong>
          <button
            type="button"
            className="btn"
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={() => setElevatedBlock(null)}
          >
            OK
          </button>
        </div>
        <p className="confirmation-summary">
          Bloqueado para <strong>{elevatedBlock.processName}</strong> (UAC/Admin).
        </p>
      </div>
    ) : null);

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-end',
        padding: 10,
        boxSizing: 'border-box',
        background: 'transparent',
        pointerEvents: 'none',
        userSelect: 'none'
      }}
    >
      <div
        data-testid="mascot-confirmation-slot"
        onMouseEnter={handleMouseEnterInteractive}
        onMouseLeave={handleMouseLeaveInteractive}
        style={{
          pointerEvents: resolvedConfirmationSlot ? 'auto' : 'none',
          width: '100%',
          marginBottom: resolvedConfirmationSlot ? 6 : 0
        }}
      >
        {resolvedConfirmationSlot}
      </div>

      <div
        data-testid="mascot-interactive-body"
        onMouseEnter={handleMouseEnterInteractive}
        onMouseLeave={handleMouseLeaveInteractive}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{
          pointerEvents: 'auto',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          padding: '10px 12px',
          borderRadius: 18,
          background: 'rgba(13, 18, 28, 0.88)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
          cursor: 'grab'
        }}
        title="Clique para abrir a Janela Principal ou arraste para mover"
      >
        {badgeCount > 0 && (
          <button
            type="button"
            onClick={() => void handleShowMain()}
            aria-label={`${badgeCount} novo(s) artefato(s)`}
            style={{
              position: 'absolute',
              top: -6,
              right: -6,
              minWidth: 22,
              height: 22,
              padding: '0 6px',
              borderRadius: 999,
              border: '1px solid #0b0e14',
              background: '#38bdf8',
              color: '#0b0e14',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            {badgeCount}
          </button>
        )}

        <Avatar state={avatarState} size={112} rms={avatarRms} errorMessage={errorMessage} />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}
        >
          <button
            type="button"
            className="btn"
            onClick={() => void handleToggleMute()}
            disabled={!sessionActive}
            style={{ padding: '4px 8px', fontSize: 11 }}
          >
            {muted ? 'Ativar Voz' : 'Mutar'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleShowMain()}
            style={{ padding: '4px 8px', fontSize: 11 }}
          >
            Abrir
          </button>
          {computerUseEnabled && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void handleKillSwitch()}
              style={{ padding: '4px 8px', fontSize: 11 }}
              title="KillSwitch (Shift+Esc)"
              data-testid="mascot-kill-switch"
            >
              Kill
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
