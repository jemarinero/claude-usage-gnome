import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {formatPct} from './lib/usage.js';
import {UsageClient} from './lib/client.js';

export default class ClaudeUsagePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const client = new UsageClient(settings);
        window.connect('close-request', () => {
            client.destroy();
            return false;
        });

        const page = new Adw.PreferencesPage({title: 'General', icon_name: 'preferences-system-symbolic'});
        window.add(page);

        // ---------- Datos ----------
        const data = new Adw.PreferencesGroup({
            title: 'Datos',
            description: 'Se usa el token OAuth de Claude Code. Inicia sesion con "claude" en una terminal si aun no lo has hecho.',
        });
        page.add(data);

        const status = new Adw.ActionRow({title: 'Estado', subtitle: 'Sin comprobar'});
        const testBtn = new Gtk.Button({label: 'Comprobar', valign: Gtk.Align.CENTER});
        status.add_suffix(testBtn);
        data.add(status);

        testBtn.connect('clicked', async () => {
            testBtn.sensitive = false;
            status.subtitle = 'Comprobando...';
            try {
                const usage = await client.fetch(null);
                status.subtitle = `Conectado. 5h ${formatPct(usage.fiveHour)}, 7d ${formatPct(usage.sevenDay)}`;
            } catch (e) {
                status.subtitle = e.message;
            } finally {
                testBtn.sensitive = true;
            }
        });

        const interval = new Adw.SpinRow({
            title: 'Intervalo de actualizacion',
            subtitle: 'Segundos. Por debajo de 300 la API puede limitar las peticiones.',
            adjustment: new Gtk.Adjustment({lower: 60, upper: 3600, step_increment: 30, page_increment: 300}),
        });
        settings.bind('refresh-interval', interval, 'value', Gio.SettingsBindFlags.DEFAULT);
        data.add(interval);

        const creds = new Adw.EntryRow({title: 'Fichero de credenciales (vacio = automatico)'});
        settings.bind('credentials-path', creds, 'text', Gio.SettingsBindFlags.DEFAULT);
        data.add(creds);

        // ---------- Panel ----------
        const panel = new Adw.PreferencesGroup({title: 'Panel'});
        page.add(panel);

        const positions = ['left', 'center', 'right'];
        const pos = new Adw.ComboRow({
            title: 'Posicion',
            model: Gtk.StringList.new(['Izquierda', 'Centro', 'Derecha']),
            selected: Math.max(0, positions.indexOf(settings.get_string('panel-position'))),
        });
        pos.connect('notify::selected', () => settings.set_string('panel-position', positions[pos.selected]));
        panel.add(pos);

        const labels = new Adw.SwitchRow({title: 'Mostrar "5h" y "7d"'});
        settings.bind('show-window-labels', labels, 'active', Gio.SettingsBindFlags.DEFAULT);
        panel.add(labels);

        const reset = new Adw.SwitchRow({title: 'Mostrar tiempo hasta el reinicio'});
        settings.bind('show-reset-in-panel', reset, 'active', Gio.SettingsBindFlags.DEFAULT);
        panel.add(reset);

        const icon = new Adw.EntryRow({title: 'Icono personalizado (ruta a SVG/PNG, vacio = logo de Claude)'});
        settings.bind('icon-path', icon, 'text', Gio.SettingsBindFlags.DEFAULT);
        panel.add(icon);

        // ---------- Colores ----------
        const colors = new Adw.PreferencesGroup({title: 'Avisos de color'});
        page.add(colors);

        const warn = new Adw.SpinRow({
            title: 'Amarillo a partir de (%)',
            adjustment: new Gtk.Adjustment({lower: 1, upper: 100, step_increment: 5}),
        });
        settings.bind('warn-threshold', warn, 'value', Gio.SettingsBindFlags.DEFAULT);
        colors.add(warn);

        const crit = new Adw.SpinRow({
            title: 'Rojo a partir de (%)',
            adjustment: new Gtk.Adjustment({lower: 1, upper: 100, step_increment: 5}),
        });
        settings.bind('critical-threshold', crit, 'value', Gio.SettingsBindFlags.DEFAULT);
        colors.add(crit);
    }
}
