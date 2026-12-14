import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {formatPct, formatRemaining, levelFor} from './lib/usage.js';
import {UsageClient} from './lib/client.js';
import {ProgressBar} from './lib/bar.js';

const BAR_COLOR = '#d97757';

const USAGE_PAGE = 'https://claude.ai/settings/usage';
const MIN_INTERVAL = 60;
const DEFAULT_ICON = 'claude.svg';

/**
 * Caja vertical compatible con todas las versiones: GNOME 48+ usa "orientation"
 * y GNOME 51 elimino la antigua propiedad "vertical".
 */
function verticalBox(params) {
    const box = new St.BoxLayout(params);
    if ('orientation' in box)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

const ClaudeUsageIndicator = GObject.registerClass(
class ClaudeUsageIndicator extends PanelMenu.Button {
    _init(ext) {
        super._init(0.5, 'Claude Usage');
        this._ext = ext;
        this._settings = ext.getSettings();
        this._client = new UsageClient(this._settings);
        this._cancellable = new Gio.Cancellable();
        this._timerId = 0;
        this._debounceId = 0;
        this._monitor = null;
        this._usage = null;
        this._lastUpdate = null;
        this._error = null;
        this._busy = false;

        this._buildPanel();
        this._buildMenu();

        this._settingsIds = [
            'refresh-interval', 'credentials-path',
        ].map(k => this._settings.connect(`changed::${k}`, () => this._restart()));
        this._settingsIds.push(...[
            'warn-threshold', 'critical-threshold', 'show-window-labels', 'show-reset-in-panel', 'icon-path',
        ].map(k => this._settings.connect(`changed::${k}`, () => {
            this._updateIcon();
            this._render();
        })));

        this._restart();
    }

    // ---------- UI ----------

    _buildPanel() {
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box claude-usage-box'});
        this._icon = new St.Icon({style_class: 'system-status-icon claude-usage-icon'});
        this._updateIcon();

        this._label5h = new St.Label({text: '--', y_align: Clutter.ActorAlign.CENTER, style_class: 'claude-usage-label'});
        this._label7d = new St.Label({text: '--', y_align: Clutter.ActorAlign.CENTER, style_class: 'claude-usage-label'});

        box.add_child(this._icon);
        box.add_child(this._label5h);
        box.add_child(this._label7d);
        this.add_child(box);
    }

    _updateIcon() {
        const custom = this._settings.get_string('icon-path');
        let file = custom ? Gio.File.new_for_path(custom) : null;
        if (!file || !file.query_exists(null))
            file = this._ext.dir.get_child('icons').get_child(DEFAULT_ICON);
        this._icon.gicon = new Gio.FileIcon({file});
    }

    _buildMenu() {
        this._item5h = this._addInfoItem('Sesion (5 h)');
        this._item7d = this._addInfoItem('Semana (7 dias)');
        this._itemSonnet = this._addInfoItem('Semana Sonnet');
        this._itemOpus = this._addInfoItem('Semana Opus');
        this._itemExtra = this._addInfoItem('Uso extra');

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._statusItem = new PopupMenu.PopupMenuItem('', {reactive: false});
        this._statusItem.label.add_style_class_name('claude-usage-status');
        this.menu.addMenuItem(this._statusItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const refresh = new PopupMenu.PopupMenuItem('Actualizar ahora');
        refresh.connect('activate', () => this._refresh());
        this.menu.addMenuItem(refresh);

        const open = new PopupMenu.PopupMenuItem('Abrir uso en claude.ai');
        open.connect('activate', () => Gio.AppInfo.launch_default_for_uri(USAGE_PAGE, null));
        this.menu.addMenuItem(open);

        const prefs = new PopupMenu.PopupMenuItem('Preferencias');
        prefs.connect('activate', () => this._ext.openPreferences());
        this.menu.addMenuItem(prefs);

        this.menu.connect('open-state-changed', (_m, isOpen) => {
            if (isOpen)
                this._render();
        });
    }

    _addInfoItem(title) {
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false});
        const box = verticalBox({x_expand: true, style_class: 'claude-usage-item'});
        const row = new St.BoxLayout({x_expand: true});
        const name = new St.Label({text: title, x_expand: true, style_class: 'claude-usage-item-title'});
        const value = new St.Label({text: '--', style_class: 'claude-usage-item-value'});
        row.add_child(name);
        row.add_child(value);

        const bar = new ProgressBar('claude-usage-bar', BAR_COLOR);

        const sub = new St.Label({text: '', style_class: 'claude-usage-item-sub'});
        box.add_child(row);
        box.add_child(bar.actor);
        box.add_child(sub);
        item.add_child(box);
        this.menu.addMenuItem(item);

        return {item, value, bar, sub};
    }

    _setLevelClass(actor, level) {
        for (const l of ['normal', 'warning', 'critical'])
            actor.remove_style_class_name(`claude-usage-${l}`);
        actor.add_style_class_name(`claude-usage-${level}`);
    }

    _renderWindow(entry, w, warn, crit) {
        if (!w) {
            entry.item.visible = false;
            return;
        }
        entry.item.visible = true;
        const level = levelFor(w.pct, warn, crit);
        entry.value.text = formatPct(w);
        this._setLevelClass(entry.value, level);
        entry.bar.set(w.pct, level);

        if (w.resetsAt) {
            const time = GLib.DateTime.new_from_unix_local(Math.floor(w.resetsAt.getTime() / 1000));
            entry.sub.text = `Se reinicia en ${formatRemaining(w.resetsAt)} (${time.format('%a %H:%M')})`;
        } else {
            entry.sub.text = '';
        }
    }

    _render() {
        const warn = this._settings.get_int('warn-threshold');
        const crit = this._settings.get_int('critical-threshold');
        const showNames = this._settings.get_boolean('show-window-labels');
        const showReset = this._settings.get_boolean('show-reset-in-panel');
        const u = this._usage;

        const fmt = (w, name) => {
            let t = formatPct(w);
            if (showNames)
                t += ` ${name}`;
            if (showReset && w?.resetsAt)
                t += ` (${formatRemaining(w.resetsAt)})`;
            return t;
        };
        this._label5h.text = fmt(u?.fiveHour, '5h');
        this._label7d.text = fmt(u?.sevenDay, '7d');
        this._setLevelClass(this._label5h, levelFor(u?.fiveHour?.pct, warn, crit));
        this._setLevelClass(this._label7d, levelFor(u?.sevenDay?.pct, warn, crit));

        this._renderWindow(this._item5h, u?.fiveHour, warn, crit);
        this._renderWindow(this._item7d, u?.sevenDay, warn, crit);
        this._renderWindow(this._itemSonnet, u?.sevenDaySonnet, warn, crit);
        this._renderWindow(this._itemOpus, u?.sevenDayOpus, warn, crit);

        if (u?.extra) {
            this._itemExtra.item.visible = true;
            const used = u.extra.used ?? 0;
            const limit = u.extra.limit;
            this._itemExtra.value.text = limit ? `${(used / 100).toFixed(2)} / ${(limit / 100).toFixed(2)}` : `${(used / 100).toFixed(2)}`;
            this._itemExtra.bar.visible = false;
            this._itemExtra.sub.text = 'Creditos de uso extra este mes';
        } else {
            this._itemExtra.item.visible = false;
        }

        let status;
        if (this._error)
            status = this._error;
        else if (this._lastUpdate)
            status = `Actualizado a las ${this._lastUpdate.format('%H:%M')}`;
        else
            status = 'Cargando...';
        if (this._error && this._lastUpdate)
            status += `\nUltimo dato bueno: ${this._lastUpdate.format('%H:%M')}`;
        this._statusItem.label.text = status;
        this._statusItem.label.clutter_text.line_wrap = true;
    }

    // ---------- Datos ----------

    _restart() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
        this._watchCredentials();
        const interval = Math.max(MIN_INTERVAL, this._settings.get_int('refresh-interval'));
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh();
    }

    _watchCredentials() {
        if (this._monitor) {
            this._monitor.cancel();
            this._monitor = null;
        }
        try {
            const file = Gio.File.new_for_path(this._client.credentialsPath());
            this._monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, null);
            // Claude Code reescribe el fichero al renovar el token: refrescamos al detectarlo.
            this._monitor.connect('changed', (_m, _f, _o, event) => {
                if (event !== Gio.FileMonitorEvent.CHANGES_DONE_HINT && event !== Gio.FileMonitorEvent.CREATED)
                    return;
                if (this._debounceId)
                    GLib.source_remove(this._debounceId);
                this._debounceId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
                    this._debounceId = 0;
                    this._refresh();
                    return GLib.SOURCE_REMOVE;
                });
            });
        } catch (e) {
            console.warn(`[claude-usage] No se pudo vigilar el fichero de credenciales: ${e.message}`);
        }
    }

    async _refresh() {
        if (this._busy)
            return;
        this._busy = true;
        try {
            this._usage = await this._client.fetch(this._cancellable);
            this._lastUpdate = GLib.DateTime.new_now_local();
            this._error = null;
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            this._error = e.message;
            console.warn(`[claude-usage] ${e.message}`);
        } finally {
            this._busy = false;
        }
        if (!this._cancellable.is_cancelled())
            this._render();
    }

    destroy() {
        this._cancellable.cancel();
        if (this._timerId)
            GLib.source_remove(this._timerId);
        if (this._debounceId)
            GLib.source_remove(this._debounceId);
        this._timerId = 0;
        this._debounceId = 0;
        this._monitor?.cancel();
        this._monitor = null;
        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._client.destroy();
        this._client = null;
        this._settings = null;
        super.destroy();
    }
});

export default class ClaudeUsageExtension extends Extension {
    enable() {
        this._indicator = new ClaudeUsageIndicator(this);
        const settings = this.getSettings();
        const pos = settings.get_string('panel-position');
        const box = ['left', 'center', 'right'].includes(pos) ? pos : 'right';
        Main.panel.addToStatusArea(this.uuid, this._indicator, box === 'right' ? 0 : -1, box);
        this._posId = settings.connect('changed::panel-position', () => {
            this.disable();
            this.enable();
        });
        this._posSettings = settings;
    }

    disable() {
        if (this._posId) {
            this._posSettings.disconnect(this._posId);
            this._posId = 0;
            this._posSettings = null;
        }
        this._indicator?.destroy();
        this._indicator = null;
    }
}
