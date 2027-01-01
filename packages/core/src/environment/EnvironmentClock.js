const HOUR = 3600000;
const DAY = HOUR * 24;
const formatters = new Map();

function formatter(timeZone) {
    if (!formatters.has(timeZone)) {
        formatters.set(timeZone, new Intl.DateTimeFormat('en-GB', {
            timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
        }));
    }
    return formatters.get(timeZone);
}

// Encode wall-clock fields as a UTC-shaped number so calculations never depend on the host timezone.
function offsetAt(utc, settings, longitude) {
    if (settings.display === 'solar') return Math.round(longitude * HOUR / 15);
    const seconds = Math.floor(utc / 1000) * 1000;
    const fields = {};
    for (const { type, value } of formatter(settings.timeZone).formatToParts(seconds)) {
        if (type !== 'literal') fields[type] = Number(value);
    }
    return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second) - seconds;
}

export function wallTime(utc, settings, longitude) {
    const iso = new Date(utc + offsetAt(utc, settings, longitude)).toISOString();
    return { date: iso.slice(0, 10), clock: iso.slice(11, 19), minutes: Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) };
}

export function parseWallTime(date, minutes, settings, longitude) {
    const midnight = Date.parse(date + 'T00:00:00Z');
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date ||
        !Number.isFinite(minutes) || minutes < 0 || minutes > 1440) throw new RangeError('日期或时间无效');
    const local = midnight + minutes * 60000;
    // Check both sides of a DST transition. Choose the earlier occurrence of duplicated times.
    const offsets = new Set([-DAY, 0, DAY].map(d => offsetAt(local + d, settings, longitude)));
    const candidates = [...offsets].map(offset => local - offset)
        .filter(utc => utc + offsetAt(utc, settings, longitude) === local);
    if (!candidates.length) throw new RangeError('该时区在此日期跳过了这个时刻，请另选时间');
    return Math.min(...candidates);
}

// Midnight itself can be skipped by daylight saving time (and occasionally a whole day is skipped).
function dayBoundary(date, settings, longitude) {
    try {
        return parseWallTime(date, 0, settings, longitude);
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        const midnight = Date.parse(date + 'T00:00:00Z');
        let low = midnight - DAY, high = midnight + 2 * DAY;
        while (high - low > 1) {
            const mid = Math.floor((low + high) / 2);
            if (mid + offsetAt(mid, settings, longitude) < midnight) low = mid;
            else high = mid;
        }
        return high;
    }
}

// Find the geometric horizon crossing on the displayed local day. Search in
// UTC so the day can include a timezone change or a repeated hour.
export function horizonTime(date, settings, location, rising, altitude) {
    const tomorrow = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
    const end = dayBoundary(tomorrow, settings, location.longitude);
    let lo = dayBoundary(date, settings, location.longitude);
    const above = utc => altitude(utc) >= 0;
    let previous = above(lo);
    while (lo < end) {
        let hi = Math.min(end, lo + HOUR / 4);
        const current = above(hi);
        if (previous !== current && current === rising) {
            while (hi - lo > 1000) {
                const mid = Math.floor((lo + hi) / 2);
                if (above(mid) === rising) hi = mid;
                else lo = mid;
            }
            return hi;
        }
        previous = current;
        lo = hi;
    }
    throw new RangeError(rising ? '该位置当天没有日出' : '该位置当天没有日落');
}

export class EnvironmentClock {
    constructor(settings) {
        this.configure(settings);
    }

    configure(settings, { utc, playing } = {}) {
        this.settings = settings;
        this.utc = settings.mode === 'realtime' ? Date.now() : utc ?? Date.parse(settings.startUtc);
        this.playing = settings.mode === 'simulated' && (playing ?? settings.autoPlay);
        this.speed = settings.speed;
        this.loop = null;
    }

    tick(seconds, longitude) {
        const s = this.settings;
        if (s.mode === 'realtime') {
            this.utc = Date.now();
        } else if (this.playing && seconds > 0 && this.speed) {
            this.utc += this.speed * seconds * HOUR;
            if (s.loopDay) {
                if (!this.loop || this.loop.longitude !== longitude) {
                    const date = wallTime(Date.parse(s.startUtc), s, longitude).date;
                    const tomorrow = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
                    const start = dayBoundary(date, s, longitude);
                    const end = dayBoundary(tomorrow, s, longitude);
                    this.loop = { longitude, start, length: end - start };
                }
                const { start, length } = this.loop;
                this.utc = start + ((this.utc - start) % length + length) % length;
            }
        }
    }
}
