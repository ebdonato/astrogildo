export interface TrayMenuItem {
  label?: string;
  type?: 'normal' | 'separator';
  enabled?: boolean;
  visible?: boolean;
  click?: () => void;
}

export interface TrayLike {
  setToolTip(toolTip: string): void;
  setContextMenu(menu: unknown): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  destroy(): void;
}

export interface TrayState {
  muted: boolean;
  computerUseActive: boolean;
}

export interface TrayManagerOptions {
  createTray: () => TrayLike;
  buildMenu: (template: TrayMenuItem[]) => unknown;
  onShowMain: () => void;
  onToggleMascot: () => void;
  onToggleMute: () => void;
  onDisableComputerUse?: () => void;
  onQuit: () => void;
}

/**
 * Manages the Windows System Tray icon and its context menu.
 */
export class TrayManager {
  private readonly createTray: () => TrayLike;
  private readonly buildMenu: (template: TrayMenuItem[]) => unknown;
  private readonly onShowMain: () => void;
  private readonly onToggleMascot: () => void;
  private readonly onToggleMute: () => void;
  private readonly onDisableComputerUse?: () => void;
  private readonly onQuit: () => void;

  private tray: TrayLike | null = null;
  private state: TrayState = {
    muted: false,
    computerUseActive: false
  };

  constructor(options: TrayManagerOptions) {
    this.createTray = options.createTray;
    this.buildMenu = options.buildMenu;
    this.onShowMain = options.onShowMain;
    this.onToggleMascot = options.onToggleMascot;
    this.onToggleMute = options.onToggleMute;
    this.onDisableComputerUse = options.onDisableComputerUse;
    this.onQuit = options.onQuit;
  }

  init(): void {
    if (this.tray) {
      return;
    }
    const tray = this.createTray();
    tray.setToolTip('Astrogildo');
    tray.on('double-click', () => {
      this.onShowMain();
    });
    this.tray = tray;
    this.refreshMenu();
  }

  updateState(next: Partial<TrayState>): void {
    this.state = { ...this.state, ...next };
    this.refreshMenu();
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  private refreshMenu(): void {
    if (!this.tray) {
      return;
    }

    const template: TrayMenuItem[] = [
      {
        label: 'Abrir Janela Principal',
        click: () => this.onShowMain()
      },
      {
        label: 'Alternar Modo Mascote',
        click: () => this.onToggleMascot()
      },
      {
        label: this.state.muted ? 'Ativar Voz' : 'Mutar Voz',
        click: () => this.onToggleMute()
      }
    ];

    if (this.state.computerUseActive && this.onDisableComputerUse) {
      template.push({
        label: 'Desativar Computer-Use',
        click: () => this.onDisableComputerUse?.()
      });
    }

    template.push(
      { type: 'separator' },
      {
        label: 'Sair do Astrogildo',
        click: () => this.onQuit()
      }
    );

    this.tray.setContextMenu(this.buildMenu(template));
  }
}
