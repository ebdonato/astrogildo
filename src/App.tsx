import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DiagnosticsClientContext,
  EnvironmentDiagnosticReport,
  MicrophonePermissionStatus
} from '../electron/diagnostics/DiagnosticsService';
import type { SessionRuntimeState } from '../electron/realtime/RealtimeOrchestrator';
import type {
  Personality,
  SavePersonalityInput
} from '../electron/personalities/PersonalityManager';
import type { Artifact, MenuOption } from '../electron/store/ArtifactStore';
import type {
  DataRecord,
  DataRecordUpsertInput,
  Note,
  NoteUpsertInput
} from '../electron/store/NotesRecordsStore';
import type { ThumbnailBoard } from '../electron/store/ThumbnailBoardStore';
import type { AppSettings, AppSettingsPatch } from '../electron/store/settingsSchema';
import type { SecretsStatus } from '../electron/store/SecretsManager';
import type {
  ComputerUseState,
  ElevatedWindowBlockInfo
} from '../electron/windows/ComputerUseBridge';
import type {
  ConfirmationDecision,
  ConfirmationRequest
} from '../electron/windows/riskClassifier';
import { AudioEngine } from './audio/AudioEngine';
import { ArtifactPanel } from './components/ArtifactPanel/ArtifactPanel';
import { Avatar, type AvatarState } from './components/Avatar/Avatar';
import { ConfirmationCard } from './components/ComputerUse/ConfirmationCard';
import { SettingsModal, type SettingsTab } from './components/Settings/SettingsModal';

async function collectMicrophoneContext(): Promise<DiagnosticsClientContext> {
  const context: DiagnosticsClientContext = {};

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      const mapped: Record<PermissionState, MicrophonePermissionStatus> = {
        granted: 'granted',
        denied: 'denied',
        prompt: 'not-determined'
      };
      context.microphonePermission = mapped[perm.state];
    } catch {
      // Ignore unsupported permission query in older Chromium/Electron contexts
    }
  }

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      context.devices = allDevices
        .filter((d) => d.kind === 'audioinput')
        .map((d, index) => ({
          deviceId: d.deviceId || `audioinput-${index}`,
          label: d.label || `Microfone ${index + 1}`
        }));
    } catch {
      // Ignore enumeration errors when mediaDevices is unavailable
    }
  }

  return context;
}

const INITIAL_SESSION_STATE: SessionRuntimeState = {
  active: false,
  muted: false,
  voiceInputMode: 'push_to_talk',
  avatarState: 'idle',
  errorMessage: null,
  streamingAssistantText: '',
  session: null
};

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [secretsStatus, setSecretsStatus] = useState<SecretsStatus>({
    openai: false,
    gemini: false,
    exa: false,
    brave: false
  });
  const [sessionState, setSessionState] = useState<SessionRuntimeState>(INITIAL_SESSION_STATE);
  const [inputRms, setInputRms] = useState(0);
  const [outputRms, setOutputRms] = useState(0);
  const [textDraft, setTextDraft] = useState('');
  const [sessionBusy, setSessionBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<EnvironmentDiagnosticReport | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [personalities, setPersonalities] = useState<Personality[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [records, setRecords] = useState<DataRecord[]>([]);
  const [computerUseState, setComputerUseState] = useState<ComputerUseState>({
    enabled: false,
    workerRunning: false,
    lastError: null
  });
  const [computerUseBusy, setComputerUseBusy] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] = useState<ConfirmationRequest | null>(null);
  const [elevatedBlock, setElevatedBlock] = useState<ElevatedWindowBlockInfo | null>(null);
  const [thumbnailBoard, setThumbnailBoard] = useState<ThumbnailBoard>({
    nextNumber: 1,
    cards: []
  });

  const runDiagnostics = useCallback(async () => {
    if (!window.astrogildo) {
      return;
    }
    setDiagnosticsLoading(true);
    try {
      const clientContext = await collectMicrophoneContext();
      const report = await window.astrogildo.diagnostics.run(clientContext);
      setDiagnostics(report);
      setSecretsStatus(report.secrets);
    } finally {
      setDiagnosticsLoading(false);
    }
  }, []);

  const audioEngineRef = useRef<AudioEngine | null>(null);

  useEffect(() => {
    let active = true;
    const loadInitialState = async () => {
      if (!window.astrogildo) {
        if (active) {
          setLocalError('Bridge IPC do Electron indisponível (preload não inicializado).');
        }
        return;
      }
      try {
        const clientContext = await collectMicrophoneContext();
        const [
          loadedSettings,
          loadedSecrets,
          loadedSession,
          diagReport,
          loadedPersonalities,
          loadedNotes,
          loadedRecords,
          loadedComputerUse,
          loadedBoard
        ] = await Promise.all([
          window.astrogildo.settings.get(),
          window.astrogildo.secrets.status(),
          window.astrogildo.session.getState(),
          window.astrogildo.diagnostics.run(clientContext),
          window.astrogildo.personalities.list(),
          window.astrogildo.notes.list(),
          window.astrogildo.records.list(),
          window.astrogildo.computerUse.getState(),
          window.astrogildo.thumbnails.getBoard()
        ]);
        if (active) {
          setSettings(loadedSettings);
          setSecretsStatus(loadedSecrets);
          setSessionState(loadedSession);
          setDiagnostics(diagReport);
          setPersonalities(loadedPersonalities);
          setNotes(loadedNotes);
          setRecords(loadedRecords);
          setComputerUseState(loadedComputerUse);
          setThumbnailBoard(loadedBoard);
          if (loadedSession.session?.id) {
            const loadedArtifacts = await window.astrogildo.artifacts.list(
              loadedSession.session.id
            );
            if (active) {
              setArtifacts(loadedArtifacts);
            }
          }
        }
      } catch (error) {
        if (active) {
          setLocalError(error instanceof Error ? error.message : String(error));
        }
      }
    };
    void loadInitialState();

    const unsubState = window.astrogildo?.session.onStateSync((next) => {
      audioEngineRef.current?.setMuted(next.muted);
      setSessionState(next);
    });
    const unsubAvatar = window.astrogildo?.session.onAvatarState((avatarState: AvatarState) => {
      setSessionState((prev) => ({ ...prev, avatarState }));
    });
    const unsubArtifact = window.astrogildo?.artifacts.onEvent((event) => {
      switch (event.type) {
        case 'artifact_created':
          setArtifacts((prev) =>
            prev.some((a) => a.id === event.artifact.id)
              ? prev.map((a) => (a.id === event.artifact.id ? event.artifact : a))
              : [...prev, event.artifact]
          );
          break;
        case 'artifact_updated':
          setArtifacts((prev) =>
            prev.some((a) => a.id === event.artifact.id)
              ? prev.map((a) => (a.id === event.artifact.id ? event.artifact : a))
              : [...prev, event.artifact]
          );
          break;
        case 'note_saved':
          setNotes((prev) => [event.note, ...prev.filter((n) => n.id !== event.note.id)]);
          break;
        case 'note_deleted':
          setNotes((prev) => prev.filter((n) => n.id !== event.noteId));
          break;
        case 'record_saved':
          setRecords((prev) => [event.record, ...prev.filter((r) => r.id !== event.record.id)]);
          break;
        case 'record_deleted':
          setRecords((prev) => prev.filter((r) => r.id !== event.recordId));
          break;
        case 'thumbnail_board_updated':
          setThumbnailBoard(event.board);
          break;
      }
    });

    const unsubComputerUse = window.astrogildo?.computerUse.onStateChange((next) => {
      setComputerUseState(next);
      if (!next.enabled) {
        setPendingConfirmation(null);
      }
    });

    const unsubConfirmation = window.astrogildo?.computerUse.onConfirmation((req) => {
      setPendingConfirmation(req);
    });

    const unsubElevatedBlock = window.astrogildo?.computerUse.onElevatedBlock((info) => {
      setElevatedBlock(info);
    });

    return () => {
      active = false;
      unsubState?.();
      unsubAvatar?.();
      unsubArtifact?.();
      unsubComputerUse?.();
      unsubConfirmation?.();
      unsubElevatedBlock?.();
      void audioEngineRef.current?.stop();
    };
  }, []);

  const currentSessionId = sessionState.session?.id ?? null;
  useEffect(() => {
    let active = true;
    if (!window.astrogildo || !currentSessionId) {
      setArtifacts([]);
      return;
    }
    void window.astrogildo.artifacts.list(currentSessionId).then((items) => {
      if (active) {
        setArtifacts(items);
      }
    });
    return () => {
      active = false;
    };
  }, [currentSessionId]);

  const handleSaveSettings = async (patch: AppSettingsPatch) => {
    if (!window.astrogildo) {
      return;
    }
    const updated = await window.astrogildo.settings.update(patch);
    setSettings(updated);
  };

  const handleRefreshPersonalities = async () => {
    if (!window.astrogildo) {
      return;
    }
    const list = await window.astrogildo.personalities.list();
    setPersonalities(list);
  };

  const handleSelectPersonality = async (slug: string) => {
    if (!window.astrogildo) {
      return;
    }
    const updated = await window.astrogildo.settings.update({ personality: slug });
    setSettings(updated);
  };

  const handleSavePersonality = async (input: SavePersonalityInput): Promise<Personality> => {
    if (!window.astrogildo) {
      throw new Error('Bridge Astrogildo indisponível.');
    }
    const saved = await window.astrogildo.personalities.save(input);
    await handleRefreshPersonalities();
    return saved;
  };

  const handleDeletePersonality = async (slug: string) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.personalities.delete(slug);
    const [updatedSettings, list] = await Promise.all([
      window.astrogildo.settings.get(),
      window.astrogildo.personalities.list()
    ]);
    setSettings(updatedSettings);
    setPersonalities(list);
  };

  const handleReloadSecrets = async () => {
    if (!window.astrogildo) {
      return;
    }
    const refreshed = await window.astrogildo.secrets.reload();
    setSecretsStatus(refreshed);
    await runDiagnostics();
  };

  const handleOpenMicSettings = async () => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.diagnostics.openMicSettings();
  };

  const handleToggleComputerUse = async () => {
    if (!window.astrogildo || computerUseBusy) {
      return;
    }
    setComputerUseBusy(true);
    setLocalError(null);
    try {
      const next = await window.astrogildo.computerUse.setEnabled(!computerUseState.enabled);
      setComputerUseState(next);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setComputerUseBusy(false);
    }
  };

  const handleTestWorker = async () => {
    if (!window.astrogildo) {
      return;
    }
    setDiagnosticsLoading(true);
    try {
      const workerResult = await window.astrogildo.computerUse.testWorker();
      setDiagnostics((prev) =>
        prev
          ? { ...prev, computerUseWorker: workerResult }
          : null
      );
      if (!diagnostics) {
        await runDiagnostics();
      }
    } finally {
      setDiagnosticsLoading(false);
    }
  };

  const openSettings = (tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleToggleSession = async () => {
    if (!window.astrogildo || sessionBusy) {
      return;
    }
    setSessionBusy(true);
    setLocalError(null);
    try {
      if (sessionState.active) {
        await audioEngineRef.current?.stop();
        audioEngineRef.current = null;
        setInputRms(0);
        setOutputRms(0);
        const stopped = await window.astrogildo.session.stop();
        setSessionState(stopped);
      } else {
        const started = await window.astrogildo.session.start();
        setSessionState(started);

        const engine = new AudioEngine();
        audioEngineRef.current = engine;
        await engine.start(
          (onMessage) => window.astrogildo.audio.openChannel(onMessage),
          {
            onInputRms: (rms) => setInputRms(rms),
            onOutputRms: (rms) => setOutputRms(rms)
          }
        );
        engine.setMuted(started.muted);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setLocalError(msg);
      await audioEngineRef.current?.stop();
      audioEngineRef.current = null;
    } finally {
      setSessionBusy(false);
    }
  };

  const handleToggleMute = async () => {
    if (!window.astrogildo) {
      return;
    }
    const nextMuted = !sessionState.muted;
    audioEngineRef.current?.setMuted(nextMuted);
    const updated = await window.astrogildo.voice.setMuted(nextMuted);
    setSessionState(updated);
  };

  const handleSendText = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = textDraft.trim();
    if (!trimmed || !window.astrogildo || !sessionState.active) {
      return;
    }
    setTextDraft('');
    setLocalError(null);
    try {
      const updated = await window.astrogildo.session.sendText(trimmed);
      setSessionState(updated);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleMenuSelect = async (artifactId: string, option: MenuOption) => {
    if (!window.astrogildo || !sessionState.active) {
      return;
    }
    setLocalError(null);
    try {
      const updated = await window.astrogildo.artifacts.menuSelect({
        artifactId,
        optionId: option.id,
        value: option.value
      });
      setSessionState(updated);
      setArtifacts((prev) =>
        prev.map((item) =>
          item.id === artifactId && item.type === 'menu'
            ? { ...item, selectedOptionId: option.id }
            : item
        )
      );
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleUpsertNote = async (input: NoteUpsertInput) => {
    if (!window.astrogildo) {
      return;
    }
    const saved = await window.astrogildo.notes.upsert(input);
    setNotes((prev) => [saved, ...prev.filter((n) => n.id !== saved.id)]);
  };

  const handleDeleteNote = async (id: string) => {
    if (!window.astrogildo) {
      return;
    }
    const res = await window.astrogildo.notes.delete(id);
    if (res.deleted) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
    }
  };

  const handleUpsertRecord = async (input: DataRecordUpsertInput) => {
    if (!window.astrogildo) {
      return;
    }
    const saved = await window.astrogildo.records.upsert(input);
    setRecords((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
  };

  const handleDeleteRecord = async (id: string) => {
    if (!window.astrogildo) {
      return;
    }
    const res = await window.astrogildo.records.delete(id);
    if (res.deleted) {
      setRecords((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleCopyArtifactImage = async (sessionId: string, artifactId: string) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.artifacts.copyImage(sessionId, artifactId);
  };

  const handleExportArtifactImage = async (sessionId: string, artifactId: string) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.artifacts.exportImage(sessionId, artifactId);
  };

  const handleRevertThumbnailVersion = async (number: number, versionId: string) => {
    if (!window.astrogildo) {
      return;
    }
    const updated = await window.astrogildo.thumbnails.revert(number, versionId);
    setThumbnailBoard(updated);
  };

  const handleCopyThumbnail = async (number: number) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.thumbnails.copy(number);
  };

  const handleExportThumbnail = async (number: number) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.thumbnails.exportPng(number);
  };

  const handleRespondConfirmation = async (
    requestId: string,
    decision: ConfirmationDecision
  ) => {
    if (!window.astrogildo) {
      return;
    }
    await window.astrogildo.computerUse.respondConfirmation(requestId, decision);
    setPendingConfirmation(null);
  };

  const handleKillSwitch = async () => {
    if (!window.astrogildo) {
      return;
    }
    setComputerUseBusy(true);
    try {
      const next = await window.astrogildo.computerUse.kill();
      setComputerUseState(next);
      setPendingConfirmation(null);
    } finally {
      setComputerUseBusy(false);
    }
  };

  const hasAnyVoiceKey = secretsStatus.openai || secretsStatus.gemini;
  const activeRms =
    sessionState.avatarState === 'speaking'
      ? outputRms
      : sessionState.avatarState === 'listening'
        ? inputRms
        : 0;
  const lastRmsSentRef = useRef<{ value: number; at: number }>({ value: 0, at: 0 });
  useEffect(() => {
    const emitRms = window.astrogildo?.session.emitAvatarRms;
    if (!emitRms) {
      return;
    }
    const now = performance.now();
    const prev = lastRmsSentRef.current;
    const isResetToZero = activeRms === 0 && prev.value !== 0;
    if (isResetToZero || now - prev.at >= 33) {
      lastRmsSentRef.current = { value: activeRms, at: now };
      emitRms(activeRms);
    }
  }, [activeRms]);
  const effectiveError = localError ?? sessionState.errorMessage;
  const messages = sessionState.session?.messages ?? [];
  const criticalIssues = diagnostics?.criticalIssues ?? [];

  return (
    <div className="main-window">
      <header className="topbar">
        <div className="brand">
          <span className="brand-title">Astrogildo</span>
          <span className="badge">
            <span className={`badge-dot ${hasAnyVoiceKey ? 'ok' : 'missing'}`} />
            {hasAnyVoiceKey ? 'Chave de voz configurada' : 'Sem chave em .env.local'}
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className={`btn ${sessionState.active ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void handleToggleSession()}
            disabled={sessionBusy}
          >
            {sessionState.active ? 'Encerrar Sessão' : 'Iniciar Sessão'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void handleToggleMute()}
            disabled={!sessionState.active}
          >
            {sessionState.muted ? 'Desmutar' : 'Mutar'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void window.astrogildo?.window.hideToMascot()}
          >
            Modo Mascote
          </button>
          <button
            type="button"
            className={`btn ${computerUseState.enabled ? 'btn-computer-use-active' : ''}`}
            onClick={() => void handleToggleComputerUse()}
            disabled={computerUseBusy}
            aria-pressed={computerUseState.enabled}
          >
            {computerUseState.enabled ? 'ComputerUse: ON' : 'ComputerUse: OFF'}
          </button>
          <button type="button" className="btn" onClick={() => openSettings('diagnostics')}>
            Diagnóstico
          </button>
          <button type="button" className="btn" onClick={() => openSettings('general')}>
            Configurações
          </button>
        </div>
      </header>

      {computerUseState.enabled ? (
        <div
          className="computer-use-indicator"
          role="status"
          aria-live="polite"
          aria-label="ComputerUseMode ativo"
        >
          <div className="computer-use-indicator-content">
            <span className="badge-dot ok" />
            <strong>ComputerUseMode ATIVO</strong>
            <span>
              Worker PowerShell/.NET {computerUseState.workerRunning ? 'em execução' : 'em espera'} —
              controle de tela, mouse e teclado habilitado.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void handleKillSwitch()}
            disabled={computerUseBusy}
            data-testid="kill-switch-button"
          >
            KillSwitch (Shift+Esc)
          </button>
        </div>
      ) : null}

      {pendingConfirmation ? (
        <ConfirmationCard
          request={pendingConfirmation}
          onRespond={(id, decision) => void handleRespondConfirmation(id, decision)}
        />
      ) : null}

      {elevatedBlock ? (
        <div
          className="alert-banner elevated-block-banner"
          role="alert"
          data-testid="elevated-window-block-notice"
        >
          <div className="alert-banner-content">
            <strong>ElevatedWindowBlock ({elevatedBlock.processName}):</strong>{' '}
            <span>
              {elevatedBlock.message} O isolamento UIPI do Windows impede que aplicativos em modo
              Usuário Padrão controlem janelas elevadas; interaja manualmente com essa janela ou
              feche-a para continuar.
            </span>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => setElevatedBlock(null)}
          >
            Dispensar
          </button>
        </div>
      ) : null}

      {criticalIssues.length > 0 ? (
        <div className="alert-banner" role="alert">
          <div className="alert-banner-content">
            <strong>Pendência crítica no EnvironmentDiagnostic:</strong>{' '}
            <span>{criticalIssues[0].title} — {criticalIssues[0].message}</span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openSettings('diagnostics')}
          >
            Abrir EnvironmentDiagnostic
          </button>
        </div>
      ) : null}

      <main className="workspace">
        <section className="stage">
          <Avatar
            state={effectiveError && !sessionState.active ? 'error' : sessionState.avatarState}
            rms={activeRms}
            errorMessage={effectiveError}
          />

          <p className="stage-caption">
            {effectiveError
              ? effectiveError
              : sessionState.active
                ? `Session ativa (${sessionState.voiceInputMode === 'toggle' ? 'Toggle VAD' : 'Push-to-Talk'}).`
                : hasAnyVoiceKey
                  ? 'Clique em "Iniciar Sessão" para conversar por voz ou texto.'
                  : 'Nenhuma chave de API configurada em .env.local. Abra Configurações para verificar o status.'}
          </p>

          <form className="session-text-form" onSubmit={(e) => void handleSendText(e)}>
            <input
              type="text"
              className="input session-text-input"
              placeholder={
                sessionState.active
                  ? 'Digite uma mensagem na Session ativa...'
                  : 'Inicie uma Session para enviar texto...'
              }
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              disabled={!sessionState.active}
              aria-label="Mensagem de texto da Session"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!sessionState.active || textDraft.trim().length === 0}
            >
              Enviar
            </button>
          </form>
        </section>

        <aside className="artifact-panel-placeholder" aria-label="Session e ArtifactPanel">
          <ArtifactPanel
            sessionActive={sessionState.active}
            artifacts={artifacts}
            notes={notes}
            records={records}
            thumbnailBoard={thumbnailBoard}
            onMenuSelect={handleMenuSelect}
            onCopyImage={handleCopyArtifactImage}
            onExportImage={handleExportArtifactImage}
            onUpsertNote={handleUpsertNote}
            onDeleteNote={handleDeleteNote}
            onUpsertRecord={handleUpsertRecord}
            onDeleteRecord={handleDeleteRecord}
            onRevertThumbnailVersion={handleRevertThumbnailVersion}
            onCopyThumbnail={handleCopyThumbnail}
            onExportThumbnail={handleExportThumbnail}
          />

          <h2 className="panel-heading">Histórico da Session</h2>
          <div className="transcript-list">
            {messages.length === 0 && !sessionState.streamingAssistantText ? (
              <p className="transcript-empty">Nenhuma mensagem registrada nesta Session.</p>
            ) : (
              <>
                {messages.map((msg) => (
                  <div key={msg.id} className={`transcript-item transcript-${msg.role}`}>
                    <div className="transcript-meta">
                      <span>{msg.role === 'user' ? 'Você' : 'Astrogildo'}</span>
                      <span>{msg.modality === 'voice' ? 'voz' : 'texto'}</span>
                    </div>
                    <div className="transcript-body">{msg.text}</div>
                  </div>
                ))}
                {sessionState.streamingAssistantText ? (
                  <div className="transcript-item transcript-assistant">
                    <div className="transcript-meta">
                      <span>Astrogildo</span>
                      <span>ao vivo</span>
                    </div>
                    <div className="transcript-body">{sessionState.streamingAssistantText}</div>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <h2 className="panel-heading">Status</h2>
          <div className="status-card">
            <div className="status-row">
              <span>Provedor de Voz</span>
              <strong>
                {sessionState.active && sessionState.session
                  ? sessionState.session.provider
                  : (settings?.providers.voice ?? 'openai')}
              </strong>
            </div>
            <div className="status-row">
              <span>Modo de Voz</span>
              <strong>{sessionState.voiceInputMode}</strong>
            </div>
            <div className="status-row">
              <span>Push-to-Talk</span>
              <strong>{settings?.hotkeys.pushToTalk ?? 'F9'}</strong>
            </div>
            <div className="status-row">
              <span>Personality</span>
              <strong>
                {personalities.find((p) => p.slug === settings?.personality)?.title ??
                  settings?.personality ??
                  'Equilibrado'}
              </strong>
            </div>
            <div className="status-row">
              <span>Toggle Voz</span>
              <strong>{settings?.hotkeys.toggleVoice ?? 'Ctrl+Shift+Space'}</strong>
            </div>
            <div className="status-row">
              <span>Atalho Global</span>
              <strong>
                {diagnostics?.globalHotkey.engine === 'globalShortcut'
                  ? 'globalShortcut (fallback)'
                  : diagnostics?.globalHotkey.engine ?? 'uninitialized'}
              </strong>
            </div>
          </div>
        </aside>
      </main>

      {settingsOpen && settings ? (
        <SettingsModal
          settings={settings}
          secretsStatus={secretsStatus}
          diagnostics={diagnostics}
          diagnosticsLoading={diagnosticsLoading}
          personalities={personalities}
          initialTab={settingsTab}
          onSave={handleSaveSettings}
          onSelectPersonality={handleSelectPersonality}
          onSavePersonality={handleSavePersonality}
          onDeletePersonality={handleDeletePersonality}
          onRefreshPersonalities={handleRefreshPersonalities}
          onReloadSecrets={handleReloadSecrets}
          onRunDiagnostics={runDiagnostics}
          onTestWorker={handleTestWorker}
          onOpenMicSettings={handleOpenMicSettings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </div>
  );
};
