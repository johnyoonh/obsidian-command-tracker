import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import { around } from 'monkey-around';
import { App, Notice, Platform, Plugin } from 'obsidian';
import {
  AUTO_EXPORT_CADENCE,
  DEFAULT_SETTINGS,
  EXPORT_FORMAT,
  SettingTab,
  Settings,
} from './settings';
import { CustomApp, CommandPalettePluginInstance, Command, PluginInstance } from './types';
import { CommandTrackerView, VIEW_TYPE_COMMAND_TRACKER } from './view';
import { CommandTrackerDatabase } from './database';
import { ConfirmReloadModal } from './confirm-reload-modal';
import { resolveFileName } from './utils';

dayjs.extend(customParseFormat);

const RUN_TYPE = {
  hotkey: 'hotkey',
  cmdPalette: 'command-palette',
} as const;

type RunType = (typeof RUN_TYPE)[keyof typeof RUN_TYPE];

export const getEnabledPluginById = (app: App, pluginId: string): PluginInstance | null => {
  return (app as CustomApp)?.internalPlugins?.getEnabledPluginById(pluginId) || null;
};

export default class CommandTracker extends Plugin {
  settings: Settings;
  private _settingTab: SettingTab;
  private _db: CommandTrackerDatabase;
  private _autoExportTimer: number | null = null;
  private _uninstallWrapper: {
    executeCommand?: () => void;
    onChooseItem?: () => void;
  } = {};

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(
      VIEW_TYPE_COMMAND_TRACKER,
      (leaf) => new CommandTrackerView(leaf, this.settings, () => this.saveSettings()),
    );

    this.addCommand({
      id: 'view-command-tracker',
      name: 'View command tracker',
      callback: async () => this.viewCommandTracker(),
    });

    this.addCommand({
      id: 'export-command-tracker',
      name: 'Export command tracker data',
      callback: async () => {
        await this.exportData();
      },
    });

    this._settingTab = new SettingTab(this.app, this);
    this.addSettingTab(this._settingTab);

    this.app.workspace.onLayoutReady(async () => {
      this._db = new CommandTrackerDatabase((this.app as CustomApp).appId);
      await this._db.open();
      const handlingDatabase = this.handlingDatabase.bind(this);
      this._uninstallWrapper.executeCommand = around((this.app as CustomApp).commands, {
        executeCommand(orgMethod): (command: Command, ev: Event) => boolean {
          return (command: Command, ev: Event) => {
            handlingDatabase(command, RUN_TYPE.hotkey);
            return orgMethod && orgMethod.call(this, command, ev);
          };
        },
      });

      const commandPalette = getEnabledPluginById(
        this.app,
        'command-palette',
      ) as CommandPalettePluginInstance;
      if (commandPalette) {
        this._uninstallWrapper.onChooseItem = around(commandPalette.modal, {
          onChooseItem(orgMethod): (command: Command, ev: Event) => boolean {
            return function (command: Command, ev: Event): boolean {
              handlingDatabase(command, RUN_TYPE.cmdPalette);
              return orgMethod ? orgMethod.call(this, command, ev) : true;
            };
          },
        });
      }
    });

    this.saveCurrentVersionNumber();
  }

  async onunload(): Promise<void> {
    if (this._uninstallWrapper.executeCommand) {
      this._uninstallWrapper.executeCommand();
      this._uninstallWrapper.executeCommand = undefined;
    }
    if (this._uninstallWrapper.onChooseItem) {
      this._uninstallWrapper.onChooseItem();
      this._uninstallWrapper.onChooseItem = undefined;
    }
    if (this._autoExportTimer) {
      window.clearTimeout(this._autoExportTimer);
      this._autoExportTimer = null;
    }
    if (Platform.isDesktopApp && this.settings.viewCommandTracker?.isProtectData) {
      this._db.close();
    } else {
      await this._db.deleteDatabase();
    }
  }

  async loadSettings(): Promise<void> {
    const loadData = await this.loadData();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loadData,
      viewCommandTracker: {
        ...DEFAULT_SETTINGS.viewCommandTracker,
        ...(loadData?.viewCommandTracker || {}),
      },
    };
    await this.saveSettings();
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async viewCommandTracker(): Promise<void> {
    await this.app.workspace
      .getLeaf(true)
      .setViewState({ type: VIEW_TYPE_COMMAND_TRACKER, active: true });
  }

  private async exportData({ silent = false }: { silent?: boolean } = {}): Promise<void> {
    const records = await this._db.getAll();
    const exportFormat = this.settings.viewCommandTracker.exportFormat;
    const exportPath = (this.settings.viewCommandTracker.exportPath ?? '').trim();
    const exportFileName = this.settings.viewCommandTracker.exportFileName;
    const extension = exportFormat === EXPORT_FORMAT.csv ? 'csv' : 'json';
    const fileName = `${resolveFileName(exportFileName)}.${extension}`;
    const filePath = exportPath ? `${exportPath.replace(/\/$/, '')}/${fileName}` : fileName;

    if (exportPath) {
      await this.ensureExportDirectory(exportPath);
    }

    let output = '';
    const app = this.app as CustomApp;
    if (exportFormat === EXPORT_FORMAT.csv) {
      const headers = 'uid,id,command,hotkeys,date,hotkeyCount,cmdPaletteCount';
      const rows = records.map((rec) => {
        const command = app.commands.commands[rec.id ?? ''];
        let hotkeys = '';
        if (command?.hotkeys) {
          hotkeys = Array.isArray(command.hotkeys)
            ? command.hotkeys.map((hk: { key: string }) => hk.key).join(' or ')
            : command.hotkeys.key ?? '';
        }
        return `${rec.uid},${rec.id},${command?.name ?? ''},${hotkeys},${rec.date},${rec.hotkeyCount ?? 0},${rec.cmdPaletteCount ?? 0}`;
      });
      output = [headers, ...rows].join('\n');
    } else {
      // Aggregate counts per command ID (sum across all dates)
      const summary = records.reduce(
        (acc, rec) => {
          if (!rec.id) return acc;
          const command = app.commands.commands[rec.id];
          let hotkeys = '';
          if (command?.hotkeys) {
            hotkeys = Array.isArray(command.hotkeys)
              ? command.hotkeys.map((hk: { key: string }) => hk.key).join(' or ')
              : command.hotkeys.key ?? '';
          }
          acc[rec.id] = acc[rec.id] ?? {
            command: command?.name ?? '',
            hotkeys: hotkeys,
            hotkeyCount: 0,
            cmdPaletteCount: 0,
          };
          acc[rec.id].hotkeyCount += rec.hotkeyCount ?? 0;
          acc[rec.id].cmdPaletteCount += rec.cmdPaletteCount ?? 0;
          return acc;
        },
        {} as Record<
          string,
          { command: string; hotkeys: string; hotkeyCount: number; cmdPaletteCount: number }
        >,
      );
      output = JSON.stringify(summary, null, 2);
    }

    await this.app.vault.adapter.write(filePath, output);
    this.settings.viewCommandTracker.lastAutoExportAt = dayjs().toISOString();
    await this.saveSettings();
    if (!silent) {
      new Notice(`Command tracker data exported to ${filePath}`);
    }
  }

  private async ensureExportDirectory(exportPath: string): Promise<void> {
    const cleanPath = exportPath.replace(/\/$/, '');
    if (!cleanPath) return;

    const parts = cleanPath.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const exists = await this.app.vault.adapter.exists(current);
      if (!exists) {
        await this.app.vault.adapter.mkdir(current);
      }
    }
  }

  private async handlingDatabase(command: Command, runType: RunType): Promise<void> {
    if (this.settings.viewCommandTracker.isStopTracing) {
      return;
    }
    await this.deleteRecords();
    await this.registerRecord(command, runType);
    this.scheduleAutoExport();
  }

  private scheduleAutoExport(): void {
    if (!this.settings.viewCommandTracker.autoExportOnChange) {
      return;
    }
    if (!this.isAutoExportDue()) {
      return;
    }

    if (this._autoExportTimer) {
      window.clearTimeout(this._autoExportTimer);
    }

    this._autoExportTimer = window.setTimeout(() => {
      this._autoExportTimer = null;
      void this.exportData({ silent: true });
    }, 5000);
  }

  private isAutoExportDue(): boolean {
    const lastAutoExportAt = this.settings.viewCommandTracker.lastAutoExportAt;
    if (!lastAutoExportAt) {
      return true;
    }

    const lastExport = dayjs(lastAutoExportAt);
    if (!lastExport.isValid()) {
      return true;
    }

    const now = dayjs();
    if (this.settings.viewCommandTracker.autoExportCadence === AUTO_EXPORT_CADENCE.daily) {
      return now.format('YYYY-MM-DD') !== lastExport.format('YYYY-MM-DD');
    }

    return now.diff(lastExport, 'day') >= 7;
  }

  private async deleteRecords(): Promise<void> {
    const records = await this._db.getAll();
    const maximumRecords = this.settings.viewCommandTracker.maximumRecords;
    if (records.length >= maximumRecords) {
      const referenceUid = records.length - maximumRecords + (records[0].uid ?? 0);
      await this._db.deleteExceededRecords(referenceUid);
    }
    const retentionPeriod = this.settings.viewCommandTracker.retentionPeriod;
    const referenceDate = parseInt(dayjs().subtract(retentionPeriod, 'd').format('YYYYMMDD'), 10);
    await this._db.deleteOverdueRecords(referenceDate);
  }

  private async registerRecord(command: Command, runType: RunType): Promise<void> {
    const date = parseInt(dayjs().format('YYYYMMDD'), 10);
    const usedCommands = await this._db.searchSameDateAndId(date, command.id);
    const usedCommand = usedCommands.length ? usedCommands[0] : null;
    if (usedCommand) {
      const { uid = 0, hotkeyCount = 0, cmdPaletteCount = 0 } = usedCommand;
      if (runType === RUN_TYPE.hotkey) {
        await this._db.update(uid, { hotkeyCount: hotkeyCount + 1 });
      } else {
        await this._db.update(uid, { cmdPaletteCount: cmdPaletteCount + 1 });
      }
    } else {
      const counts = {
        hotkeyCount: runType === RUN_TYPE.hotkey ? 1 : 0,
        cmdPaletteCount: runType === RUN_TYPE.cmdPalette ? 1 : 0,
      };
      await this._db.add({ id: command.id, date, ...counts });
    }
  }

  private async saveCurrentVersionNumber(): Promise<void> {
    const currentVersion = this.manifest.version;
    const knownVersion = this.settings.viewCommandTracker.version;
    if (knownVersion) {
      if (currentVersion !== knownVersion) {
        this.settings.viewCommandTracker.version = currentVersion;
        await this.saveSettings();
        new ConfirmReloadModal(this.app).open();
      }
    } else {
      this.settings.viewCommandTracker.version = currentVersion;
      await this.saveSettings();
    }
  }
}
