import { App, ButtonComponent, Platform, PluginSettingTab, Setting } from 'obsidian';
import CommandTracker from './main';
import { CommandTrackerDatabase } from './database';
import { CustomApp } from './types';

const SETTING_TYPE = {
  viewCommandTracker: 'viewCommandTracker',
} as const;

export interface ViewCommandTrackerSettings {
  viewType: string;
  hiddenColumns: string[];
  dateFormat: string;
  isProtectData: boolean;
  isStopTracing: boolean;
  maximumRecords: number;
  retentionPeriod: number;
  exportFormat: string;
  exportPath: string;
  exportFileName: string;
  autoExportOnChange: boolean;
  autoExportCadence: string;
  lastAutoExportAt: string;
  sortColumn: string;
  sortDirection: string;
  version: string;
}

export interface Settings {
  [SETTING_TYPE.viewCommandTracker]: ViewCommandTrackerSettings;
}

export const VIEW_TYPE: Record<string, string> = {
  perCmd: 'Count per command',
  perCmdAndDay: 'Count per command and day',
};

export const DATE_FORMAT: Record<string, string> = {
  yyyymmdd: 'yyyy/mm/dd',
  mmddyyyy: 'mm/dd/yyyy',
  ddmmyyyy: 'dd/mm/yyyy',
};

export const EXPORT_FORMAT: Record<string, string> = {
  json: 'JSON',
  csv: 'CSV',
};

export const MAXIMUM_RECORD_COUNT: number[] = [2000, 3000, 4000];

export const RETENTION_PERIOD: number[] = [60, 90, 180, 365];

export const CONFIGURABLE_COLUMNS = [
  { name: 'Hotkeys', field: 'hotkeys' },
  { name: 'Date', field: 'date' },
  { name: 'Count > Total', field: 'totalCount' },
  { name: 'Count > Hotkeys', field: 'hotkeyCount' },
  { name: 'Count > Command palette', field: 'cmdPaletteCount' },
];

export const SORTABLE_COLUMNS = [
  { name: 'Command', field: 'command' },
  { name: 'Hotkeys', field: 'hotkeys' },
  { name: 'Date', field: 'date' },
  { name: 'Count > Total', field: 'totalCount' },
  { name: 'Count > Hotkeys', field: 'hotkeyCount' },
  { name: 'Count > Command palette', field: 'cmdPaletteCount' },
];

export const SORT_DIRECTIONS: Record<string, string> = {
  none: '',
  asc: 'asc',
  desc: 'desc',
};

export const AUTO_EXPORT_CADENCE: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
};

const VIEW_COMMAND_TRACKER_DEFAULT_SETTINGS = {
  viewType: VIEW_TYPE.perCmd,
  hiddenColumns: [] as string[],
  dateFormat: DATE_FORMAT.yyyymmdd,
  isProtectData: false,
  isStopTracing: false,
  maximumRecords: 2000,
  retentionPeriod: 60,
  exportFormat: EXPORT_FORMAT.csv,
  exportPath: '99_meta/assets',
  exportFileName: 'command-tracker-export',
  autoExportOnChange: true,
  autoExportCadence: AUTO_EXPORT_CADENCE.weekly,
  lastAutoExportAt: '',
  sortColumn: 'totalCount',
  sortDirection: SORT_DIRECTIONS.desc,
  version: '',
} as const;

export const DEFAULT_SETTINGS: Settings = {
  [SETTING_TYPE.viewCommandTracker]: VIEW_COMMAND_TRACKER_DEFAULT_SETTINGS,
} as const;

const DELETION_CONFIRMATION_TEXT = 'Delete';

export class SettingTab extends PluginSettingTab {
  private _deleteBtn: ButtonComponent;
  private _db: CommandTrackerDatabase;

  constructor(
    app: App,
    private _plugin: CommandTracker,
  ) {
    super(app, _plugin);

    this._db = new CommandTrackerDatabase((this.app as CustomApp).appId);
    this._db.open();
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.addClass('ct-settings');

    this.setForViewCommandTrackerCommand(containerEl);
  }

  private setForViewCommandTrackerCommand(containerEl: HTMLElement): void {
    const settingType = SETTING_TYPE.viewCommandTracker;
    const settings = this._plugin.settings[settingType];

    new Setting(containerEl)
      .setName(`Initial view type`)
      .setDesc(`Select the initial view type for the table.`)
      .addDropdown((item) =>
        item
          .addOptions(
            Object.values(VIEW_TYPE).reduce(
              (obj, v) => ((obj[v] = v), obj),
              {} as typeof VIEW_TYPE,
            ),
          )
          .setValue(settings.viewType)
          .onChange(async (value) => {
            settings.viewType = value;
            await this._plugin.saveData(this._plugin.settings);
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () => (settings.viewType = DEFAULT_SETTINGS[settingType].viewType);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Initial show columns')
      .setHeading()
      .setDesc('Select the columns to be shown in the table initially.');

    CONFIGURABLE_COLUMNS.forEach(({ name, field }) => {
      new Setting(containerEl)
        .setName(name)
        .addToggle((toggle) =>
          toggle.setValue(!settings.hiddenColumns.includes(field)).onChange(async (value) => {
            if (value) {
              settings.hiddenColumns = settings.hiddenColumns.filter((col) => col !== field);
            } else {
              if (!settings.hiddenColumns.includes(field)) {
                settings.hiddenColumns.push(field);
              }
            }
            await this._plugin.saveSettings();
          }),
        )
        .setClass('ct-toggle-show-column');
    });

    new Setting(containerEl)
      .setName(`Date format`)
      .setDesc(`Select the date format for the cells.`)
      .addDropdown((item) =>
        item
          .addOptions(
            Object.values(DATE_FORMAT).reduce(
              (obj, v) => ((obj[v] = v), obj),
              {} as typeof DATE_FORMAT,
            ),
          )
          .setValue(settings.dateFormat)
          .onChange(async (value) => {
            settings.dateFormat = value;
            await this._plugin.saveData(this._plugin.settings);
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.dateFormat = DEFAULT_SETTINGS[settingType].dateFormat);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Initial sort')
      .setDesc('Applied when Command Tracker opens. Sorting the table updates this setting.')
      .addDropdown((item) =>
        item
          .addOptions({
            '': 'None',
            ...SORTABLE_COLUMNS.reduce(
              (obj, v) => ((obj[v.field] = v.name), obj),
              {} as Record<string, string>,
            ),
          })
          .setValue(settings.sortColumn)
          .onChange(async (value) => {
            settings.sortColumn = value;
            if (!value) {
              settings.sortDirection = SORT_DIRECTIONS.none;
            } else if (!settings.sortDirection) {
              settings.sortDirection = SORT_DIRECTIONS.desc;
            }
            await this._plugin.saveSettings();
            this.display();
          }),
      )
      .addDropdown((item) =>
        item
          .addOptions({
            [SORT_DIRECTIONS.none]: 'None',
            [SORT_DIRECTIONS.asc]: 'Ascending',
            [SORT_DIRECTIONS.desc]: 'Descending',
          })
          .setValue(settings.sortDirection)
          .onChange(async (value) => {
            settings.sortDirection = value;
            if (!value) {
              settings.sortColumn = '';
            } else if (!settings.sortColumn) {
              settings.sortColumn = DEFAULT_SETTINGS[settingType].sortColumn;
            }
            await this._plugin.saveSettings();
            this.display();
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () => {
          settings.sortColumn = DEFAULT_SETTINGS[settingType].sortColumn;
          settings.sortDirection = DEFAULT_SETTINGS[settingType].sortDirection;
        };
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName(`Stop tracking`)
      .setDesc(
        `When enabled, stop tracking and not write to DB. Data of before stop isn't deleted.`,
      )
      .addToggle((toggle) =>
        toggle.setValue(settings.isStopTracing).onChange(async (value) => {
          settings.isStopTracing = value;
          await this._plugin.saveData(this._plugin.settings);
        }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.isStopTracing = DEFAULT_SETTINGS[settingType].isStopTracing);
        this.addResetButton(settingEl, setDefaultValue);
      });

    if (Platform.isDesktopApp) {
      new Setting(containerEl)
        .setName(`Protect data when plugin updated, disabled, or uninstall`)
        .setDesc(
          `When enabled, protect all data of “Command Tracker” when plugin updated, disabled, or uninstall.`,
        )
        .addToggle((toggle) =>
          toggle.setValue(settings.isProtectData).onChange(async (value) => {
            settings.isProtectData = value;
            await this._plugin.saveData(this._plugin.settings);
          }),
        )
        .then((settingEl) => {
          const setDefaultValue = () =>
            (settings.isProtectData = DEFAULT_SETTINGS[settingType].isProtectData);
          this.addResetButton(settingEl, setDefaultValue);
        });
    }

    new Setting(containerEl)
      .setName(`Maximum records`)
      .setDesc(
        `Set the maximum number of records to keep. When the number of records exceeds this value, the oldest record is deleted.`,
      )
      .addDropdown((item) =>
        item
          .addOptions(
            MAXIMUM_RECORD_COUNT.reduce(
              (obj, v) => ((obj[v] = `${v}`), obj),
              {} as Record<number, string>,
            ),
          )
          .setValue(`${settings.maximumRecords}`)
          .onChange(async (value) => {
            settings.maximumRecords = parseInt(value, 10);
            await this._plugin.saveData(this._plugin.settings);
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.maximumRecords = DEFAULT_SETTINGS[settingType].maximumRecords);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName(`Retention period`)
      .setDesc(
        `Set the retention period in days. When a new record is written, records exceeding this value from the date of use are deleted.`,
      )
      .addDropdown((item) =>
        item
          .addOptions(
            RETENTION_PERIOD.reduce(
              (obj, v) => ((obj[v] = `${v}`), obj),
              {} as Record<number, string>,
            ),
          )
          .setValue(`${settings.retentionPeriod}`)
          .onChange(async (value) => {
            settings.retentionPeriod = parseInt(value, 10);
            await this._plugin.saveData(this._plugin.settings);
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.retentionPeriod = DEFAULT_SETTINGS[settingType].retentionPeriod);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName(`Export format`)
      .setDesc(`Select the format for the export file.`)
      .addDropdown((item) =>
        item
          .addOptions(
            Object.values(EXPORT_FORMAT).reduce(
              (obj, v) => ((obj[v] = v), obj),
              {} as typeof EXPORT_FORMAT,
            ),
          )
          .setValue(settings.exportFormat)
          .onChange(async (value) => {
            settings.exportFormat = value;
            await this._plugin.saveData(this._plugin.settings);
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.exportFormat = DEFAULT_SETTINGS[settingType].exportFormat);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Export output path')
      .setDesc(
        'Directory path (relative to vault root) where the export file will be written. Leave blank to write to the vault root. Example: exports/',
      )
      .addText((text) =>
        text
          .setPlaceholder('e.g. exports/')
          .setValue(settings.exportPath)
          .onChange(async (value) => {
            settings.exportPath = value.trim();
            await this._plugin.saveSettings();
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.exportPath = DEFAULT_SETTINGS[settingType].exportPath);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Export file name')
      .setDesc(
        'Format for the export file name. Use variables like $YYYY, $MM, $DD, $HH, $mm, $ss. Example: $YYYYMMDD-command-tracker',
      )
      .addText((text) =>
        text
          .setPlaceholder('e.g. command-tracker-export')
          .setValue(settings.exportFileName)
          .onChange(async (value) => {
            settings.exportFileName = value.trim();
            await this._plugin.saveSettings();
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.exportFileName = DEFAULT_SETTINGS[settingType].exportFileName);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Keep export file updated')
      .setDesc(
        'Automatically rewrite the configured export file when the selected cadence is due.',
      )
      .addToggle((toggle) =>
        toggle.setValue(settings.autoExportOnChange).onChange(async (value) => {
          settings.autoExportOnChange = value;
          await this._plugin.saveSettings();
        }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.autoExportOnChange = DEFAULT_SETTINGS[settingType].autoExportOnChange);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Auto-export cadence')
      .setDesc('Controls how often automatic exports can update the configured file.')
      .addDropdown((item) =>
        item
          .addOptions({
            [AUTO_EXPORT_CADENCE.daily]: AUTO_EXPORT_CADENCE.daily,
            [AUTO_EXPORT_CADENCE.weekly]: AUTO_EXPORT_CADENCE.weekly,
          })
          .setValue(settings.autoExportCadence)
          .onChange(async (value) => {
            settings.autoExportCadence = value;
            await this._plugin.saveSettings();
          }),
      )
      .then((settingEl) => {
        const setDefaultValue = () =>
          (settings.autoExportCadence = DEFAULT_SETTINGS[settingType].autoExportCadence);
        this.addResetButton(settingEl, setDefaultValue);
      });

    new Setting(containerEl)
      .setName('Delete all data')
      .setDesc(
        'Delete all data of "Command Tracker". If you want to delete, type "Delete" in the text box and click the "Delete" button.',
      )
      .addText((text) =>
        text
          .setPlaceholder('Delete')
          .onChange((value) => {
            if (value === DELETION_CONFIRMATION_TEXT) {
              this._deleteBtn.setDisabled(false);
            } else {
              this._deleteBtn.setDisabled(true);
            }
          })
          .inputEl.addClass('ct-delete-input'),
      )
      .addButton((button) => {
        this._deleteBtn = button;
        return button
          .setButtonText('Delete')
          .setDisabled(true)
          .onClick(async () => {
            await this._db.deleteAllRecords();
            this.display();
          });
      });

    containerEl.createDiv('ct-delete-description', (el) => {
      el.createSpan('').setText('Data of “Command Tracker” is deleted in the following cases.');
      const ulEl = el.createEl('ul');
      {
        const LiEl = ulEl.createEl('li');
        LiEl.setText('All data is deleted in the following cases.');
        const childUlEl = LiEl.createEl('ul');
        childUlEl.createEl('li').setText('When the "Delete all data" operation in the settings.');
        childUlEl.createEl('li').setText('When this plugin is updated.');
        childUlEl.createEl('li').setText('When this plugin is disabled.');
        childUlEl.createEl('li').setText('When this plugin is uninstalled.');
      }
      {
        const LiEl = ulEl.createEl('li');
        LiEl.setText('Some data is deleted in the following cases.');
        const childUlEl = LiEl.createEl('ul');
        childUlEl
          .createEl('li')
          .setText(
            'When the number of records exceeds the configured maximum (default 2000) and a new record is written, the oldest record is deleted.',
          );
        childUlEl
          .createEl('li')
          .setText(
            'When a new record is written, records that have exceeded the retention period set from the date of use (default 60 days) are deleted.',
          );
      }
    });
  }

  private addResetButton(
    settingEl: Setting,
    setDefaultValue: () => void,
    refreshView = true,
  ): void {
    settingEl.addExtraButton((button) =>
      button
        .setIcon('reset')
        .setTooltip('Reset to default')
        .onClick(async () => {
          setDefaultValue();
          await this._plugin.saveSettings();
          if (refreshView) {
            this.display();
          }
        }),
    );
  }
}
