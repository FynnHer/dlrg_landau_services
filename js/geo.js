// Reine Rechenfunktionen ohne DOM. Test: node js/geo.test.js

const EARTH_RADIUS = 6371000;
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;

function travelMeters(speedKmh, minutes) {
    return speedKmh * 1000 * minutes / 60;
}

// Welche Zeitpunkte gezeichnet werden. main = der Ring für "jetzt".
function ringTimes(minutes, kind) {
    const times = kind === 'thirds' ? [minutes / 3, minutes * 2 / 3, minutes]
        : kind === 'ahead' ? [minutes, minutes + 30, minutes + 60]
        : [minutes];
    return times.map(t => ({ minutes: t, main: t === minutes }));
}

function distanceMeters(a, b) {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

function destination(from, bearing, meters) {
    const d = meters / EARTH_RADIUS, b = rad(bearing), lat1 = rad(from.lat);
    const lat = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
    const lng = rad(from.lng) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1),
        Math.cos(d) - Math.sin(lat1) * Math.sin(lat));
    return { lat: deg(lat), lng: deg(lng) };
}

// Geschlossener Ring als [lng, lat] (GeoJSON-Reihenfolge)
function circleRing(center, meters, steps = 72) {
    const ring = [];
    for (let i = 0; i < steps; i++) {
        const p = destination(center, i * 360 / steps, meters);
        ring.push([p.lng, p.lat]);
    }
    ring.push(ring[0]);
    return ring;
}

// t = 0 ergibt a, t = 1 ergibt b (#rrggbb)
function mixColor(a, b, t) {
    const channel = i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
    return '#' + [1, 3, 5].map(i => channel(i).toString(16).padStart(2, '0')).join('');
}

function formatDuration(minutes) {
    const total = Math.round(minutes);
    const d = Math.floor(total / 1440), h = Math.floor(total % 1440 / 60), m = total % 60;
    return [d && `${d} T.`, h && `${h} Std.`, (m || total === 0) && `${m} Min.`].filter(Boolean).join(' ');
}

function formatDistance(meters) {
    if (meters < 1000) return `${Math.round(meters)} m`;
    const digits = meters < 10000 ? 2 : meters < 100000 ? 1 : 0;
    return `${(meters / 1000).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;
}

/* ---------- UTM / UTMREF (MGRS), WGS84, Krüger-Reihen ---------- */

const TM = (() => {
    const a = 6378137, f = 1 / 298.257223563, n = f / (2 - f);
    return {
        n,
        k: 0.9996 * a / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64),
        alpha: [n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16, 13 * n ** 2 / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240],
        beta: [n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96, n ** 2 / 48 + n ** 3 / 15, 17 * n ** 3 / 480],
        delta: [2 * n - 2 * n ** 2 / 3 - 2 * n ** 3, 7 * n ** 2 / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15]
    };
})();
const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLUMNS = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';

function utmZone(lat, lng) {
    if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) return 32; // Sonderfall Südnorwegen
    if (lat >= 72 && lng >= 0 && lng < 42) return lng < 9 ? 31 : lng < 21 ? 33 : lng < 33 ? 35 : 37; // Spitzbergen
    return Math.min(60, Math.floor((lng + 180) / 6) + 1);
}

function toUtm(lat, lng) {
    const zone = utmZone(lat, lng), dl = rad(lng - (zone * 6 - 183)), s = Math.sin(rad(lat));
    const c = 2 * Math.sqrt(TM.n) / (1 + TM.n);
    const t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s));
    const xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    let e = eta, n = xi;
    TM.alpha.forEach((a, i) => {
        const j = 2 * (i + 1);
        e += a * Math.cos(j * xi) * Math.sinh(j * eta);
        n += a * Math.sin(j * xi) * Math.cosh(j * eta);
    });
    return { zone, easting: 500000 + TM.k * e, northing: TM.k * n + (lat < 0 ? 1e7 : 0) };
}

function fromUtm(zone, easting, northing, south) {
    const xi = (northing - (south ? 1e7 : 0)) / TM.k, eta = (easting - 500000) / TM.k;
    let x = xi, e = eta;
    TM.beta.forEach((b, i) => {
        const j = 2 * (i + 1);
        x -= b * Math.sin(j * xi) * Math.cosh(j * eta);
        e -= b * Math.cos(j * xi) * Math.sinh(j * eta);
    });
    const chi = Math.asin(Math.sin(x) / Math.cosh(e));
    const lat = TM.delta.reduce((sum, d, i) => sum + d * Math.sin(2 * (i + 1) * chi), chi);
    return { lat: deg(lat), lng: zone * 6 - 183 + deg(Math.atan2(Math.sinh(e), Math.cos(x))) };
}

function toMgrs(lat, lng) {
    if (lat < -80 || lat > 84) return null; // Polgebiete nutzen ein anderes Gitter
    const { zone, easting, northing } = toUtm(lat, lng);
    const band = BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
    const col = COLUMNS[zone % 3][Math.floor(easting / 1e5) - 1];
    const row = ROWS[(Math.floor(northing / 1e5) + (zone % 2 ? 0 : 5)) % 20];
    const five = v => String(Math.floor(v % 1e5)).padStart(5, '0');
    return `${zone}${band} ${col}${row} ${five(easting)} ${five(northing)}`;
}

function fromMgrs(text) {
    const m = /^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d{2,10})$/.exec(text.toUpperCase().replace(/\s+/g, ''));
    if (!m || m[5].length % 2) return null;
    const zone = +m[1], bandIndex = BANDS.indexOf(m[2]);
    const col = zone >= 1 && zone <= 60 ? COLUMNS[zone % 3].indexOf(m[3]) : -1;
    if (col < 0) return null;
    const half = m[5].length / 2, size = 10 ** (5 - half);
    // Mitte des angegebenen Quadrats
    const easting = (col + 1) * 1e5 + +m[5].slice(0, half) * size + size / 2;
    const base = (ROWS.indexOf(m[4]) + (zone % 2 ? 0 : 15)) % 20 * 1e5 + +m[5].slice(half) * size + size / 2;
    const south = bandIndex < 10, min = -80 + bandIndex * 8, max = bandIndex === 19 ? 84 : min + 8;
    for (let northing = base; northing < 1e7; northing += 2e6) { // Zeilenbuchstaben wiederholen sich alle 2000 km
        const p = fromUtm(zone, easting, northing, south);
        if (p.lat > min - 0.5 && p.lat < max + 0.5) return { ...p, precision: size };
    }
    return null;
}

// Versteht Dezimalgrad, Grad/Minuten(/Sekunden), UTMREF und UTM. null = keine Koordinate.
function parseCoordinates(input) {
    const text = input.trim();
    const mgrs = fromMgrs(text);
    if (mgrs) return mgrs;

    const utm = /^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{6})\s+(\d{1,7})$/i.exec(text);
    if (utm && +utm[1] >= 1 && +utm[1] <= 60) {
        const p = fromUtm(+utm[1], +utm[3], +utm[4], utm[2].toUpperCase() < 'N');
        return { ...p, precision: 1 };
    }

    const s = text.includes('.') ? text : text.replace(/(\d),(\d)/g, '$1.$2');
    const finish = (h1, a, h2, b) => {
        if (/[EWO]/i.test(h1 || '') || /[NS]/i.test(h2 || '')) return null;
        const lat = /S/i.test(h1 || '') ? -a : a, lng = /W/i.test(h2 || '') ? -b : b;
        return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, precision: 1 } : null;
    };

    const num = '([+-]?\\d{1,3}\\.\\d+)\\s*°?', hemi = '([NSEWO])?';
    const dec = new RegExp(`^${hemi}\\s*${num}\\s*${hemi}[\\s,;]+${hemi}\\s*${num}\\s*${hemi}$`, 'i').exec(s);
    if (dec) return finish(dec[1] || dec[3], +dec[2], dec[4] || dec[6], +dec[5]);

    const part = `${hemi}\\s*(\\d{1,3})°\\s*(\\d{1,2}(?:\\.\\d+)?)['′’]\\s*(?:(\\d{1,2}(?:\\.\\d+)?)(?:["″”]|''))?`;
    const dms = new RegExp(`^${part}\\s*${hemi}[\\s,;]*${part}\\s*${hemi}$`, 'i').exec(s);
    if (dms) {
        const [, l1, d1, m1, s1 = 0, t1, l2, d2, m2, s2 = 0, t2] = dms;
        if (+m1 >= 60 || +m2 >= 60 || +s1 >= 60 || +s2 >= 60) return null;
        const value = (d, m, sec) => +d + m / 60 + sec / 3600;
        // "N 49°11' E 8°7'": das E landet in t1, gehört aber zum zweiten Teil
        return finish(l1 || t1, value(d1, m1, s1), l2 || (l1 && t1) || t2, value(d2, m2, s2));
    }
    return null;
}

if (typeof module !== 'undefined') {
    module.exports = { travelMeters, ringTimes, distanceMeters, destination, circleRing, mixColor, formatDuration, formatDistance, toMgrs, fromMgrs, parseCoordinates };
}
