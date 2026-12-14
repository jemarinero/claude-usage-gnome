// Logica pura (sin imports de GNOME) para poder probarla con node.

export const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
export const BETA_HEADER = 'oauth-2025-04-20';

/**
 * Extrae el token del JSON de ~/.claude/.credentials.json.
 * Formato conocido: { claudeAiOauth: { accessToken, refreshToken, expiresAt (ms), subscriptionType } }
 */
export function parseCredentials(text) {
    const data = JSON.parse(text);
    const oauth = data?.claudeAiOauth ?? data;
    const token = oauth?.accessToken;
    if (!token)
        throw new Error('No hay accessToken en el fichero de credenciales');
    let expiresAt = oauth.expiresAt ?? null;
    // Algunos formatos guardan segundos en vez de milisegundos.
    if (typeof expiresAt === 'number' && expiresAt < 1e12)
        expiresAt *= 1000;
    return {
        token,
        expiresAt,
        plan: oauth.subscriptionType ?? null,
    };
}

function toPct(v) {
    if (v === null || v === undefined)
        return null;
    const n = Number(v);
    if (!Number.isFinite(n))
        return null;
    // Si viene como fraccion 0..1, lo pasamos a 0..100.
    return n > 0 && n <= 1 && !Number.isInteger(n) ? n * 100 : n;
}

function toDate(v) {
    if (v === null || v === undefined || v === '')
        return null;
    if (typeof v === 'number')
        return new Date(v < 1e12 ? v * 1000 : v);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
}

function readWindow(obj) {
    if (!obj || typeof obj !== 'object')
        return null;
    const pct = toPct(obj.utilization ?? obj.utilization_pct ?? obj.used_percentage ?? obj.used_pct);
    if (pct === null)
        return null;
    return {pct, resetsAt: toDate(obj.resets_at ?? obj.reset_at ?? obj.resetsAt)};
}

const ALIASES = {
    fiveHour: ['five_hour', '5h', 'session'],
    sevenDay: ['seven_day', 'weekly', '7d', 'week'],
    sevenDaySonnet: ['seven_day_sonnet', 'weekly_sonnet'],
    sevenDayOpus: ['seven_day_opus', 'weekly_opus'],
};

/**
 * Normaliza la respuesta de /api/oauth/usage. Soporta:
 *  - formato plano: { five_hour: {utilization, resets_at}, seven_day: {...} }
 *  - "limits" como objeto: { limits: { five_hour: {...} } }
 *  - "limits" como array: { limits: [ { type|name|id: "five_hour", ... } ] }
 */
export function parseUsage(body) {
    const sources = [body];
    const limits = body?.limits;
    if (limits && !Array.isArray(limits) && typeof limits === 'object')
        sources.push(limits);

    const byKey = {};
    if (Array.isArray(limits)) {
        for (const item of limits) {
            const key = item?.type ?? item?.name ?? item?.id ?? item?.window ?? item?.claim;
            if (key)
                byKey[String(key).toLowerCase()] = item;
        }
        sources.push(byKey);
    }

    const result = {};
    for (const [field, keys] of Object.entries(ALIASES)) {
        result[field] = null;
        for (const src of sources) {
            for (const k of keys) {
                const w = readWindow(src?.[k]);
                if (w) {
                    result[field] = w;
                    break;
                }
            }
            if (result[field])
                break;
        }
    }

    const extra = body?.extra_usage;
    result.extra = extra?.is_enabled
        ? {used: extra.used_credits ?? null, limit: extra.monthly_limit ?? null}
        : null;

    if (!result.fiveHour && !result.sevenDay)
        throw new Error('La respuesta no trae limites de 5h ni de 7 dias');
    return result;
}

export function formatPct(w) {
    return w ? `${Math.round(w.pct)}%` : '--';
}

/** "2h 15m", "3d 4h", "12m" */
export function formatRemaining(date, now = new Date()) {
    if (!date)
        return '';
    let s = Math.max(0, Math.floor((date.getTime() - now.getTime()) / 1000));
    const d = Math.floor(s / 86400);
    s -= d * 86400;
    const h = Math.floor(s / 3600);
    s -= h * 3600;
    const m = Math.floor(s / 60);
    if (d > 0)
        return `${d}d ${h}h`;
    if (h > 0)
        return `${h}h ${m}m`;
    return `${m}m`;
}

export function levelFor(pct, warn, crit) {
    if (pct === null || pct === undefined)
        return 'normal';
    if (pct >= crit)
        return 'critical';
    if (pct >= warn)
        return 'warning';
    return 'normal';
}
