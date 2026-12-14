// Obtiene el uso con el token OAuth que guarda Claude Code.
// Solo usa GLib/Gio/Soup, asi que sirve tanto en la extension como en las preferencias.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';

import {USAGE_URL, BETA_HEADER, parseCredentials, parseUsage} from './usage.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

export function defaultCredentialsPath() {
    const configDir = GLib.getenv('CLAUDE_CONFIG_DIR');
    const base = configDir || GLib.build_filenamev([GLib.get_home_dir(), '.claude']);
    return GLib.build_filenamev([base, '.credentials.json']);
}

export class UsageClient {
    constructor(settings) {
        this._settings = settings;
        this._session = new Soup.Session({timeout: 20, user_agent: 'claude-usage-gnome/3'});
    }

    credentialsPath() {
        return this._settings.get_string('credentials-path') || defaultCredentialsPath();
    }

    /** Devuelve el uso normalizado. Lanza Error con un mensaje para mostrar al usuario. */
    async fetch(cancellable = null) {
        const file = Gio.File.new_for_path(this.credentialsPath());
        let contents;
        try {
            [contents] = await file.load_contents_async(cancellable);
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                throw new Error('No hay sesion de Claude Code. Ejecuta "claude" e inicia sesion.');
            throw e;
        }
        const creds = parseCredentials(new TextDecoder().decode(contents));
        if (creds.expiresAt && creds.expiresAt < Date.now())
            throw new Error('El token de Claude Code ha caducado. Abre Claude Code para renovarlo.');

        const msg = Soup.Message.new('GET', USAGE_URL);
        const h = msg.get_request_headers();
        h.append('Authorization', `Bearer ${creds.token}`);
        h.append('anthropic-beta', BETA_HEADER);
        h.append('Accept', 'application/json');

        const bytes = await this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable);
        const status = msg.get_status();
        const text = new TextDecoder().decode(bytes.get_data() ?? new Uint8Array());

        if (status === 401 || status === 403)
            throw new Error('Token de Claude Code no valido. Abre Claude Code para renovar la sesion.');
        if (status === 429)
            throw new Error('Demasiadas peticiones (429). Se reintentara en el siguiente ciclo.');
        if (status !== 200)
            throw new Error(`Error HTTP ${status}`);

        let body;
        try {
            body = JSON.parse(text);
        } catch {
            throw new Error('Respuesta no valida del servidor');
        }
        return parseUsage(body);
    }

    destroy() {
        this._session?.abort();
        this._session = null;
    }
}
