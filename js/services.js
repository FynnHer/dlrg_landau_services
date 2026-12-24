// Alle Netzwerkzugriffe. Jede Funktion wirft bei Fehlern einen Error mit deutscher Meldung,
// damit ein Ausfall nie wie "nichts gefunden" aussieht.

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function request(url, options, timeoutMs, service) {
    try {
        return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
        throw new Error(e.name === 'TimeoutError' ? `${service} antwortet nicht (Zeitüberschreitung).` : `${service} ist nicht erreichbar.`);
    }
}

const ORS_PROFILES = { walking: 'foot-walking', biking: 'cycling-regular', driving: 'driving-car' };

async function fetchIsochrones(point, mode, meters) {
    const headers = { 'Content-Type': 'application/json' };
    if (CONFIG.orsKey) headers.Authorization = CONFIG.orsKey;
    const response = await request(CONFIG.orsUrl + ORS_PROFILES[mode], {
        method: 'POST',
        headers,
        body: JSON.stringify({
            locations: [[point.lng, point.lat]],
            range: meters.map(Math.round),
            range_type: 'distance',
            attributes: ['area']
        })
    }, 60000, 'Der Wegenetz-Dienst');
    if (!response.ok) {
        const reason = { 401: 'Zugangsschlüssel abgelehnt', 403: 'Zugangsschlüssel abgelehnt oder Kontingent verbraucht', 404: 'kein Weg in der Nähe des Ortes', 429: 'zu viele Anfragen, bitte kurz warten' }[response.status];
        throw new Error(`Wegenetz-Dienst: ${reason || 'Fehler ' + response.status}.`);
    }
    const data = await response.json();
    if (!data.features?.length) throw new Error('Wegenetz-Dienst: leere Antwort.');
    return data;
}

/* ---------- Orte (Overpass / OpenStreetMap) ---------- */

const POI_GROUPS = {
    water: { name: 'Wasser', color: '#0077b6' },
    rescue: { name: 'Rettung & Hilfe', color: '#e6007e' },
    shelter: { name: 'Unterschlupf', color: '#7f4f24' },
    danger: { name: 'Gefahren', color: '#c2410c' },
    transit: { name: 'Bus & Bahn', color: '#6a4c93' },
    places: { name: 'Anlaufstellen', color: '#1f7a3a' }
};

// [Gruppe, OSM-Schlüssel, { Wert: Bezeichnung }]
const POI_TYPES = [
    ['water', 'natural', { water: 'Gewässer', beach: 'Strand' }],
    ['water', 'waterway', { weir: 'Wehr', dam: 'Staudamm', lock_gate: 'Schleuse' }],
    ['water', 'leisure', { swimming_area: 'Badestelle', marina: 'Hafen' }],
    ['water', 'man_made', { pier: 'Steg' }],
    ['rescue', 'highway', { emergency_access_point: 'Rettungspunkt' }],
    ['rescue', 'emergency', { defibrillator: 'Defibrillator', phone: 'Notruftelefon', water_rescue: 'Wasserrettung' }],
    ['rescue', 'amenity', { hospital: 'Krankenhaus', clinic: 'Klinik', police: 'Polizei', fire_station: 'Feuerwehr' }],
    ['shelter', 'amenity', { shelter: 'Unterstand', hunting_stand: 'Hochsitz' }],
    ['shelter', 'building', { barn: 'Scheune', hut: 'Hütte', cabin: 'Hütte', ruins: 'Ruine' }],
    ['shelter', 'historic', { ruins: 'Ruine' }],
    ['danger', 'natural', { cliff: 'Felskante', cave_entrance: 'Höhle' }],
    ['danger', 'man_made', { adit: 'Stollen', mineshaft: 'Schacht' }],
    ['danger', 'landuse', { quarry: 'Steinbruch' }],
    ['danger', 'railway', { level_crossing: 'Bahnübergang' }],
    ['transit', 'highway', { bus_stop: 'Bushaltestelle' }],
    ['transit', 'railway', { station: 'Bahnhof', halt: 'Haltepunkt', tram_stop: 'Straßenbahn' }],
    ['places', 'amenity', { social_facility: 'Soziale Einrichtung', nursing_home: 'Pflegeheim', pharmacy: 'Apotheke', place_of_worship: 'Kirche / Gebetshaus', toilets: 'Toilette', fuel: 'Tankstelle', school: 'Schule' }],
    ['places', 'leisure', { playground: 'Spielplatz' }],
    ['places', 'landuse', { cemetery: 'Friedhof' }]
];

function classifyPoi(tags) {
    for (const [group, key, values] of POI_TYPES) {
        if (values[tags[key]]) return { group, type: values[tags[key]] };
    }
    return null;
}

function poiQuery(point, meters, group) {
    const around = `(around:${Math.round(meters)},${point.lat},${point.lng})`;
    const byKey = {};
    for (const [g, key, values] of POI_TYPES) if (g === group) (byKey[key] ??= []).push(...Object.keys(values));
    const parts = Object.entries(byKey).map(([key, values]) => `nwr${around}["${key}"~"^(${[...new Set(values)].join('|')})$"];`);
    return `[out:json][timeout:25];(${parts.join('')});out center tags ${CONFIG.poiMaxResults};`;
}

async function fetchPois(point, meters, group) {
    const body = new URLSearchParams({ data: poiQuery(point, meters, group) });
    // Die öffentlichen Server fallen oft kurz aus: alle der Reihe nach, dann mit Pausen noch einmal
    const urls = CONFIG.overpassUrls;
    let lastError;
    for (const [i, url] of [...urls, ...urls].entries()) {
        if (i >= urls.length) await sleep(2000);
        try {
            const response = await request(url, { method: 'POST', body }, 30000, 'Der Ortsdienst');
            if (!response.ok) throw new Error(`Der Ortsdienst ist überlastet (Fehler ${response.status}).`);
            const data = await response.json();
            // Overpass meldet Abbrüche mit Status 200 und "remark" - das Ergebnis ist dann unvollständig
            if (data.remark) throw new Error('Der Ortsdienst hat die Suche abgebrochen.');
            const pois = data.elements.flatMap(e => {
                const kind = classifyPoi(e.tags || {}), at = e.center || e;
                return kind?.group === group && Number.isFinite(at.lat) ? [{ ...kind, name: e.tags.name || e.tags.ref || '', lat: at.lat, lng: at.lon }] : [];
            });
            return { pois, truncated: data.elements.length >= CONFIG.poiMaxResults };
        } catch (e) {
            lastError = e;
        }
    }
    throw lastError;
}

/* ---------- Adresssuche & Wetter ---------- */

async function searchAddress(text, bounds) {
    const params = new URLSearchParams({ format: 'jsonv2', limit: 6, 'accept-language': 'de', q: text, viewbox: bounds.toBBoxString() });
    const response = await request(`https://nominatim.openstreetmap.org/search?${params}`, {}, 15000, 'Die Adresssuche');
    if (!response.ok) throw new Error(`Die Adresssuche meldet Fehler ${response.status}.`);
    return (await response.json()).map(r => ({ lat: +r.lat, lng: +r.lon, name: r.display_name }));
}

async function fetchWeather(point) {
    const params = new URLSearchParams({
        latitude: point.lat.toFixed(2), longitude: point.lng.toFixed(2), // ca. 1 km genau: genug fürs Wetter, verrät den Ort nicht
        current: 'temperature_2m,apparent_temperature,precipitation,snowfall,wind_speed_10m,wind_gusts_10m',
        hourly: 'temperature_2m,precipitation', forecast_hours: 12,
        daily: 'sunrise,sunset', forecast_days: 2, timezone: 'auto', timeformat: 'unixtime'
    });
    const response = await request(`https://api.open-meteo.com/v1/forecast?${params}`, {}, 15000, 'Der Wetterdienst');
    if (!response.ok) throw new Error(`Der Wetterdienst meldet Fehler ${response.status}.`);
    const { current: c, hourly, daily } = await response.json();
    const wet = hourly.precipitation.findIndex(mm => mm >= 0.2);
    const sun = [...daily.sunrise.map(t => ['Sonnenaufgang', t * 1000]), ...daily.sunset.map(t => ['Sonnenuntergang', t * 1000])]
        .filter(([, t]) => t > Date.now()).sort((a, b) => a[1] - b[1])[0];
    return { temp: c.temperature_2m, feels: c.apparent_temperature, rain: c.precipitation, snow: c.snowfall, wind: c.wind_speed_10m, gusts: c.wind_gusts_10m, sun, min: Math.min(...hourly.temperature_2m), rainAt: wet < 0 ? null : hourly.time[wet] * 1000 };
}
