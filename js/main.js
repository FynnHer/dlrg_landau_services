const $ = id => document.getElementById(id);
const MODES = { walking: { name: 'Zu Fuß', speed: 5 }, biking: { name: 'Fahrrad', speed: 15 }, driving: { name: 'Auto', speed: 60 } };
const COLORS = ['#d00000', '#0057d9', '#7b2cbf', '#00705a', '#b34700', '#c2006b'];
const RING_KINDS = ['now', 'ahead', 'thirds'];

const emptyPerson = () => ({ group: '', age: null, mobility: 'normal', terrain: '', flags: [], notes: '' });
const state = { point: null, weather: null, searches: [], markers: [], layers: [], person: emptyPerson(), nextId: 1 };
const drawn = new Map(); // Suchgebiet oder Markierung -> Leaflet-Ebene

// Erzeugt Elemente nur über textContent: fremde Namen (OSM, KML) können kein HTML einschleusen
function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(c => c !== null && c !== undefined && c !== ''));
    return node;
}
const button = (text, onclick, props = {}) => el('button', { type: 'button', className: 'btn small', textContent: text, onclick, ...props });

let statusTimer;
function showStatus(text, tone = 'info', action = null) {
    clearTimeout(statusTimer);
    $('status').replaceChildren(text, ...(action ? [action] : []));
    $('status').className = `status ${tone}`;
    $('status').hidden = !text;
    if (tone === 'info') statusTimer = setTimeout(() => { $('status').hidden = true; }, action ? 12000 : 6000);
}

// Speicher kann blockiert sein (z. B. eingebettet in TYPO3): die App läuft dann ohne
function store(area, key, value) {
    try { window[area].setItem(key, JSON.stringify(value)); } catch { /* nicht kritisch */ }
}
function recall(area, key) {
    try { return JSON.parse(window[area].getItem(key)); } catch { return null; }
}
const undoButton = undo => button('Rückgängig', () => { undo(); showStatus(''); });
const saveSession = () => store('sessionStorage', 'suchradien', { searches: state.searches, markers: state.markers, person: state.person, nextId: state.nextId });

/* ---------- Karte ---------- */

const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';
const tiles = (url, attribution, options) => L.tileLayer(url, { attribution, maxZoom: 19, ...options });
const esri = name => tiles(`https://server.arcgisonline.com/ArcGIS/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`, '&copy; Esri, Maxar, Earthstar Geographics');
const BASE_LAYERS = {
    'Standard (OSM)': tiles('https://tile.openstreetmap.org/{z}/{x}/{y}.png', osm),
    'Topografisch (BKG)': tiles('https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png', '&copy; <a href="https://www.bkg.bund.de">BKG</a> (dl-de/by-2-0), <a href="https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_topplusopen.html">Datenquellen</a>', { maxNativeZoom: 18 }),
    'Satellit mit Namen': L.layerGroup([esri('World_Imagery'), esri('Reference/World_Transportation'), esri('Reference/World_Boundaries_and_Places')]),
    'Satellit': esri('World_Imagery'),
    'Gelände (OpenTopoMap)': tiles('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', `${osm}, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`, { maxNativeZoom: 17 }),
    'Fahrrad (CyclOSM)': tiles('https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', `${osm} | <a href="https://www.cyclosm.org">CyclOSM</a>`),
    'Humanitär (HOT)': tiles('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', `${osm} | <a href="https://www.hotosm.org">HOT</a>`)
};
const OVERLAYS = {
    'Wanderwege': tiles('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', '&copy; <a href="https://hiking.waymarkedtrails.org">Waymarked Trails</a>', { maxNativeZoom: 18 }),
    'Radwege': tiles('https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png', '&copy; <a href="https://cycling.waymarkedtrails.org">Waymarked Trails</a>', { maxNativeZoom: 18 }),
    'Seezeichen': tiles('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', '&copy; <a href="https://www.openseamap.org">OpenSeaMap</a>', { maxNativeZoom: 18 })
};

const map = L.map('map', { preferCanvas: true, zoomControl: false });
L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
L.control.scale({ imperial: false }).addTo(map);
L.control.layers(BASE_LAYERS, OVERLAYS).addTo(map).getContainer().querySelector('a').title = 'Kartentyp wählen';

let baseName = Object.keys(BASE_LAYERS)[0];
function restoreView() {
    const view = recall('localStorage', 'suchradien-karte');
    const usable = view && [view.lat, view.lng, view.zoom].every(Number.isFinite);
    map.setView(usable ? [view.lat, view.lng] : CONFIG.start.center, usable ? view.zoom : CONFIG.start.zoom);
    if (usable && BASE_LAYERS[view.base]) baseName = view.base;
    BASE_LAYERS[baseName].addTo(map); // die Ebenenauswahl zieht automatisch nach
}
function saveView() {
    const { lat, lng } = map.getCenter();
    store('localStorage', 'suchradien-karte', { lat, lng, zoom: map.getZoom(), base: baseName });
}
restoreView();
map.on('moveend', saveView);
map.on('baselayerchange', e => { baseName = e.name; saveView(); });
new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
const showLabels = () => $('map').classList.toggle('no-labels', map.getZoom() < 12);
map.on('zoomend', showLabels);
showLabels();

/* ---------- Pins ---------- */

const GLYPHS = {
    start: '<circle cx="12" cy="12" r="5.5" fill="#fff"/>',
    water: '<path fill="#fff" d="M12 3S5.500 10.500 5.500 15a6.500 6.500 0 0 0 13 0C18.500 10.500 12 3 12 3Z"/>',
    rescue: '<path d="M12 4v16M4 12h16"/>',
    shelter: '<path d="M3 12l9-8 9 8M6 10v10h12V10"/>',
    danger: '<path d="M12 3v11M12 20v.200"/>',
    transit: '<path d="M5 4h14v13H5zM5 11h14M8 17v3M16 17v3"/>',
    places: '<path d="M12 11v9M12 4.500v.200"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12ZM12 11.500v1"/>',
    find: '<path d="M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l6 6"/>',
    flag: '<path d="M6 21V4h13l-3 4 3 4H6"/>',
    person: '<path d="M12 4a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7ZM5 20c0-4 3-6 7-6s7 2 7 6"/>',
    check: '<path d="M4 13l5 5L20 6"/>',
    star: '<path fill="#fff" d="M12 3l2.600 6 6.400.600-4.800 4.300 1.400 6.300L12 17l-5.600 3.200 1.400-6.300L3 9.600 9.400 9Z"/>'
};
const MARKER_TYPES = {
    'Sichtung': ['eye', '#b34700'], 'Fundstück': ['find', '#7b2cbf'], 'Einsatzleitung': ['flag', '#14181d'], 'Treffpunkt': ['person', '#00705a'],
    'Gefahrenstelle': ['danger', '#c00000'], 'Abgesucht': ['check', '#4f5963'], 'Wichtiger Ort': ['star', '#0057d9']
};
const markerStyle = m => MARKER_TYPES[m.place ? 'Wichtiger Ort' : m.type] || MARKER_TYPES['Sichtung'];

// glyph und color sind immer feste Werte aus dem Code. Fremder Text kommt nur über label (textContent) hinein.
const glyphSvg = glyph => `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[glyph]}</svg>`;
function pinIcon(glyph, color, label) {
    const node = el('span', { innerHTML: `<svg class="pin-shape" viewBox="0 0 30 38" aria-hidden="true"><path fill="${color}" d="M15 37S28 23 28 14A13 13 0 0 0 2 14C2 23 15 37 15 37Z"/></svg>${glyphSvg(glyph)}` });
    if (label) node.append(el('span', { className: 'pin-label', textContent: label }));
    return L.divIcon({ html: node, className: 'pin', iconSize: [30, 38], iconAnchor: [15, 37], popupAnchor: [0, -34] });
}

const pointMarker = L.marker([0, 0], { draggable: true, autoPan: true, zIndexOffset: 1000, icon: pinIcon('start', '#14181d', 'Zuletzt gesehen'), alt: 'Zuletzt gesehen, verschiebbar' });
pointMarker.on('dragend', () => setPoint(pointMarker.getLatLng().wrap()));

/* ---------- Tippen auf die Karte ---------- */

// Der erste Tipp setzt den Ort. Danach fragt ein Menü, damit ein versehentlicher Tipp nichts verschiebt.
let popupClosedAt = 0;
map.on('popupclose', () => { popupClosedAt = Date.now(); });
map.on('popupopen', e => e.popup.getElement().querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Schließen'));
map.on('click', e => {
    if (Date.now() - popupClosedAt < 100) return; // dieser Tipp hat nur ein Fenster geschlossen
    if (state.point) {
        openMapMenu(e.latlng.wrap());
        return;
    }
    pickPoint(e.latlng.wrap());
    if (map.getZoom() < 12) showStatus('Der Ort ist noch ungenau. Karte vergrößern und den Pin an die richtige Stelle ziehen.', 'warn');
});

function openPopup(at, content) {
    setSheet(false); // am Handy Platz für das Fenster schaffen
    map.invalidateSize({ pan: false });
    L.popup({ minWidth: 230 }).setLatLng(at).setContent(content).openOn(map);
}
function openMapMenu(at) {
    openPopup(at, el('div', { className: 'menu' },
        el('strong', { textContent: toMgrs(at.lat, at.lng) || wgsText(at) }),
        button(editing ? '+ Neues Suchgebiet hier' : 'Pin hierher setzen', () => { map.closePopup(); pickPoint(at); }),
        button('Hier markieren', () => openMarkMenu(at)),
        button('Koordinaten kopieren', () => { map.closePopup(); copyPoint(at); })));
}
function openMarkMenu(at) {
    const note = el('input', { type: 'text', maxLength: 80, autocomplete: 'off' });
    openPopup(at, el('div', { className: 'menu' },
        el('label', { className: 'field' }, 'Notiz (freiwillig)', note),
        el('div', { className: 'types' }, ...Object.entries(MARKER_TYPES).map(([type, [glyph, color]]) => {
            const icon = el('i', { innerHTML: glyphSvg(glyph) });
            icon.style.background = color;
            return el('button', { type: 'button', onclick: () => { map.closePopup(); addMarker({ lat: at.lat, lng: at.lng, type, note: note.value.trim(), place: type === 'Wichtiger Ort' }); } }, icon, type);
        }))));
}
$('mark-center').addEventListener('click', () => openMarkMenu(map.getCenter().wrap()));

/* ---------- Ausgangspunkt ---------- */

const wgsText = p => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

function setPoint({ lat, lng }, zoomTo) {
    state.point = { lat, lng };
    pointMarker.setLatLng(state.point);
    updatePin();
    if (zoomTo) map.setView(state.point, Math.max(map.getZoom(), zoomTo));
    $('point-info').hidden = false;
    $('point-hint').textContent = 'Zum Verschieben den Pin auf der Karte ziehen.';
    $('point-mgrs').textContent = toMgrs(lat, lng) || 'nicht verfügbar';
    $('point-wgs').textContent = wgsText(state.point);
    updateSummary();
    renderPlaces();
    loadWeather(state.point);
}

// Der schwarze Pin ist nur die Eingabe. Berechnete Suchgebiete haben ihren eigenen, festen Pin.
function updatePin() {
    const visible = state.point && (!editing || currentTab === 'search');
    visible ? pointMarker.addTo(map) : pointMarker.remove();
    $('map').classList.toggle('picking', !state.point);
}

function clearPoint() {
    state.point = null;
    setEditing(null);
    $('point-info').hidden = true;
    $('point-hint').textContent = 'Auf die Karte tippen oder hier suchen.';
    updateSummary();
}

function startNew() {
    map.closePopup();
    clearPoint();
    openTab('search');
    setSheet(false); // am Handy die Karte zum Antippen freigeben
    showStatus('Neues Suchgebiet: Jetzt auf die Karte tippen, wo die Person zuletzt gesehen wurde.', 'warn');
}

// Neuer Ort heißt neues Suchgebiet. Der Pin bleibt sichtbar, auch wenn am Handy die Eingaben aufgehen.
function pickPoint(point, zoomTo) {
    showStatus('');
    setEditing(null);
    openTab('search');
    setSheet(true);
    map.invalidateSize({ pan: false });
    setPoint(point, zoomTo);
    if (!zoomTo) map.panInside(state.point, { padding: [50, 60] });
    if ($('sheet-toggle').offsetParent) $('panel-body').scrollTop = $('calc-form').offsetTop; // am Handy weiter zur Zeit
}

let weatherPoint = null;
const showWeather = text => document.querySelectorAll('.weather').forEach(p => { p.textContent = text; });
async function loadWeather(point) {
    weatherPoint = point;
    state.weather = null;
    showWeather('Wetter wird geladen …');
    let text;
    try {
        const w = await fetchWeather(point);
        if (point !== weatherPoint) return;
        state.weather = w;
        const wet = w.snow > 0 ? 'Schneefall' : w.rain > 0 ? `Regen ${w.rain.toLocaleString('de-DE')} mm` : 'trocken';
        text = `${Math.round(w.temp)} °C (gefühlt ${Math.round(w.feels)} °C), ${wet}, Wind ${Math.round(w.wind)} km/h, Böen ${Math.round(w.gusts)} km/h`;
        text += `.\nNächste 12 Std.: Tiefstwert ${Math.round(w.min)} °C`;
        if (w.rainAt && !(w.rain > 0 || w.snow > 0)) text += `, Niederschlag ab ${clock(w.rainAt)}`;
        if (w.sun) text += `.\n${w.sun[0]} ${clock(w.sun[1])} (in ${formatDuration((w.sun[1] - Date.now()) / 60000)})`;
    } catch (e) {
        text = e.message;
    }
    if (point !== weatherPoint) return;
    showWeather(text);
    updateEstimate();
}

// Gemeinsame Suche für Ausgangspunkt und wichtige Orte
async function findPlace(text, list, onPick) {
    list.hidden = true;
    const coordinates = parseCoordinates(text);
    if (coordinates) {
        onPick(coordinates);
        showStatus(coordinates.precision > 1 ? `Koordinate übernommen, nur auf ${formatDistance(coordinates.precision)} genau.` : 'Koordinate übernommen.');
        return;
    }
    showStatus('Suche Adresse …');
    try {
        const results = await searchAddress(text, map.getBounds());
        showStatus(results.length ? '' : 'Keine Adresse gefunden. Schreibweise prüfen oder Koordinaten eingeben.', 'warn');
        list.replaceChildren(...results.map(r => el('li', {}, el('button', {
            type: 'button', textContent: r.name,
            onclick: () => { list.hidden = true; onPick(r); }
        }))));
        list.hidden = !results.length;
    } catch (err) {
        showStatus(`${err.message} Koordinaten und Karte funktionieren weiter.`, 'error');
    }
}
$('search-form').addEventListener('submit', e => {
    e.preventDefault();
    findPlace($('q').value, $('search-results'), p => pickPoint(p, 14));
});

$('locate').addEventListener('click', () => {
    showStatus('Bestimme Standort …');
    map.locate({ enableHighAccuracy: true, timeout: 15000 });
});
map.on('locationfound', e => {
    pickPoint(e.latlng, 15);
    showStatus(`Standort übernommen, auf ${formatDistance(e.accuracy)} genau.`, e.accuracy > 200 ? 'warn' : 'info');
});
map.on('locationerror', e => showStatus(e.code === 1 ? 'Standortzugriff ist im Browser nicht erlaubt.' : 'Standort konnte nicht bestimmt werden.', 'error'));

async function copy(text, done) {
    try {
        await navigator.clipboard.writeText(text);
        showStatus(done);
    } catch {
        showStatus(`Kopieren nicht erlaubt. Bitte von Hand kopieren: ${text}`, 'warn');
    }
}
const pointText = p => [toMgrs(p.lat, p.lng), wgsText(p)].filter(Boolean).join(' | ');
const copyPoint = p => copy(pointText(p), 'Koordinaten kopiert.');
$('copy-point').addEventListener('click', () => copyPoint(state.point));

/* ---------- Eingaben ---------- */

const checked = name => document.querySelector(`input[name="${name}"]:checked`).value;
const clock = ms => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const localInput = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const seenTime = () => $('seen').value ? new Date($('seen').value).getTime() : null;

function setSheet(open) {
    document.body.classList.toggle('sheet-open', open);
    $('sheet-toggle').setAttribute('aria-expanded', open);
    $('sheet-toggle').setAttribute('aria-label', open ? 'Eingaben ausblenden' : 'Eingaben anzeigen');
}
$('sheet-toggle').addEventListener('click', () => setSheet(!document.body.classList.contains('sheet-open')));

function updateSummary() {
    const seen = checked('time-kind') === 'seen';
    const time = seen ? (seenTime() ? `gesehen ${clock(seenTime())}` : 'Uhrzeit fehlt') : `vor ${formatDuration(+$('minutes').value)}`;
    $('summary').textContent = state.point ? `${time} · ${MODES[checked('mode')].name}, ${$('speed').value.replace('.', ',')} km/h` : 'Auf die Karte tippen: Wo zuletzt gesehen?';
    $('seen-elapsed').textContent = !seenTime() ? '' : seenTime() > Date.now() ? 'Dieser Zeitpunkt liegt in der Zukunft.' : `Vor ${formatDuration((Date.now() - seenTime()) / 60000)}.`;
}

/* Reiter */
const TABS = ['search', 'result', 'map'];
let currentTab = 'search';
function updateActions() {
    $('calculate').hidden = currentTab !== 'search';
    $('calc-new').hidden = !state.searches.length || (currentTab === 'search' && !editing);
    $('calc-actions').hidden = $('calculate').hidden && $('calc-new').hidden;
    updatePin();
}
function openTab(name, focus) {
    for (const t of TABS) {
        $(`tab-${t}`).setAttribute('aria-selected', t === name);
        $(`tab-${t}`).tabIndex = t === name ? 0 : -1;
        $(`step-${t}`).hidden = t !== name;
    }
    currentTab = name;
    updateActions();
    $('panel-body').scrollTop = 0;
    if (focus) $(`tab-${name}`).focus();
}
TABS.forEach((name, i) => {
    $(`tab-${name}`).addEventListener('click', () => { openTab(name); setSheet(true); });
    $(`tab-${name}`).addEventListener('keydown', e => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (step) openTab(TABS[(i + step + TABS.length) % TABS.length], true);
    });
});

/* Tempo: folgt der Schätzung aus Person und Wetter, bis jemand selbst etwas einträgt */
const MAX_AGE = 30 * 24 * 3600000;
let speedIsManual = false;
function useSpeed(value, manual) {
    $('speed').value = value;
    speedIsManual = manual;
    updateEstimate();
    updateSummary();
}
function updateEstimate() {
    const walking = checked('mode') === 'walking', seen = checked('time-kind') === 'seen' && seenTime();
    const e = walking && estimateSpeed(state.person, state.weather, new Date(seen || Date.now()).getHours());
    const kmh = v => (v * 3.6).toFixed(1), show = v => kmh(v).replace('.', ',');
    if (!speedIsManual) $('speed').value = e ? kmh(e.speed) : MODES[checked('mode')].speed;
    if (!e) {
        $('estimate').replaceChildren(!walking ? '' : el('p', { className: 'hint', textContent: state.person.mobility === 'wheelchair' ? 'Für Rollstühle gibt es keine Schätzung. Bitte Tempo eintragen.' : 'Mit Alter und Beweglichkeit (Angaben zur Person) wird das Tempo geschätzt.' }));
        return;
    }
    const choice = (label, v) => el('button', { type: 'button', onclick: () => useSpeed(kmh(v), true), ariaPressed: $('speed').value === kmh(v) }, el('strong', { textContent: show(v) }), label);
    $('estimate').replaceChildren(
        el('p', { className: 'hint', textContent: `Geschätzt aus Person${state.weather ? ' und Wetter' : ''}. Im Zweifel „schnell“ wählen, dann wird das Gebiet größer. ` }),
        el('div', { className: 'chips speeds' }, choice('langsam', e.slow), choice('wahrscheinlich', e.speed), choice('schnell', e.fast)));
}
document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', () => { speedIsManual = false; updateEstimate(); }));
$('speed').addEventListener('input', () => { speedIsManual = true; updateEstimate(); });
function setTimeKind() {
    const seen = checked('time-kind') === 'seen';
    $('time-seen').hidden = !seen;
    $('time-duration').hidden = seen;
    $('seen').disabled = !seen; // deaktivierte Felder werden nicht geprüft
    $('minutes').disabled = seen;
    if (seen && !$('seen').value) $('seen').value = localInput(Date.now() - 30 * 60000);
}
document.querySelectorAll('input[name="time-kind"]').forEach(r => r.addEventListener('change', setTimeKind));
document.querySelectorAll('[data-minutes]').forEach(b => b.addEventListener('click', () => { $('minutes').value = b.dataset.minutes; updateSummary(); }));
['input', 'change'].forEach(type => $('calc-form').addEventListener(type, updateSummary));

let editing = null; // Suchgebiet, das die nächste Berechnung ersetzt
function setEditing(search) {
    editing = search;
    $('calculate').textContent = search ? `Suchgebiet ${search.id} aktualisieren` : 'Suchgebiet berechnen';
    updateActions();
}

function fillForm(s) {
    document.querySelector(`input[name="mode"][value="${s.mode}"]`).checked = true;
    document.querySelector('input[name="time-kind"][value="seen"]').checked = true;
    $('seen').value = localInput(s.seenAt);
    $('speed').value = s.speed;
    speedIsManual = s.speed !== MODES[s.mode].speed;
    $('rings').value = s.ringKind;
    $('network').checked = s.useNetwork;
    setTimeKind();
}

// Eingaben auf das neueste Suchgebiet stellen, nach dem Laden und nach dem Löschen
function selectLast() {
    const last = state.searches.findLast(s => s.seenAt);
    if (!last) {
        clearPoint();
        return;
    }
    fillForm(last);
    setPoint(last.point); // holt auch das Wetter neu
    setEditing(last);
}

function submitSearch(target) {
    if (!state.point) {
        openTab('search');
        showStatus('Zuerst den Ort wählen: Karte antippen, Adresse suchen oder „Mein Standort“.', 'warn');
        return;
    }
    const form = $('calc-form'), seen = checked('time-kind') === 'seen' && seenTime();
    const age = seen ? Date.now() - seen : 0;
    $('seen').setCustomValidity(!seen ? '' : age < 60000 ? 'Der Zeitpunkt muss mindestens eine Minute zurückliegen.' : age > MAX_AGE ? 'Der Zeitpunkt darf höchstens 30 Tage zurückliegen.' : '');
    if (!form.checkValidity()) {
        openTab('search');
        setSheet(true); // sonst wäre die Fehlermeldung am Handy unsichtbar
        form.reportValidity();
        return;
    }
    // Auch "vor 30 Min." wird als Uhrzeit gespeichert, damit das Gebiet später aktualisiert werden kann
    const input = { point: state.point, mode: checked('mode'), speed: +$('speed').value, seenAt: seen || Date.now() - $('minutes').value * 60000, ringKind: $('rings').value, useNetwork: $('network').checked };
    if (target) {
        if (target.ringKind !== input.ringKind) target.rings = null; // ausgeblendete Ringe gehören zur alten Stufung
        Object.assign(target, input, { hidden: false });
        calculate(target);
        zoomTo(target);
    } else {
        addSearch(input);
    }
    openTab('result');
    setSheet(false);
}
$('calc-form').addEventListener('submit', e => { e.preventDefault(); submitSearch(editing); });
$('calc-new').addEventListener('click', startNew);

/* ---------- Suchgebiete ---------- */

function addSearch(input) {
    const id = state.nextId++, search = { color: COLORS[(id - 1) % COLORS.length], colorEnd: null, hidden: false, ...input, id };
    state.searches.push(search);
    calculate(search);
    zoomTo(search);
    if (search.ringKind !== 'stats') setEditing(search);
}

// Verlauf von innen (color) nach außen (colorEnd)
const ringColor = (s, ring) => s.colorEnd && s.rings.length > 1 ? mixColor(s.color, s.colorEnd, s.rings.indexOf(ring) / (s.rings.length - 1)) : s.color;
const ringLabel = r => r.percent ? `${r.percent} %` : formatDuration(r.minutes);
const describe = s => s.ringKind === 'stats' ? `Statistik ${GROUPS[s.group].name}, ${TERRAINS[s.terrain]}` : `${MODES[s.mode].name}, ${s.speed.toLocaleString('de-DE')} km/h`;

function calculate(search) {
    pois.active.clear(); // gehören zum alten Umkreis, refresh() zeichnet neu
    if (search.seenAt) search.minutes = (Date.now() - search.seenAt) / 60000;
    search.calculatedAt = Date.now();
    const hidden = search.rings?.map(r => r.hidden) || [];
    const rings = search.ringKind === 'stats' ? statRings(groupStats(search.group, search.terrain))
        : ringTimes(search.minutes, search.ringKind).map(r => ({ ...r, meters: travelMeters(search.speed, r.minutes) }));
    search.rings = rings.map((r, i) => ({ ...r, hidden: !!hidden[i] }));
    search.network = { status: search.useNetwork ? 'loading' : 'off' };
    refresh(search); // die Luftlinie steht sofort, das Wegenetz kommt nach
    if (search.useNetwork) loadNetwork(search);
}

async function loadNetwork(search) {
    const run = search.network = { status: 'loading' };
    const meters = search.rings.map(r => r.meters).filter(m => m <= CONFIG.orsMaxMeters);
    let result;
    if (!meters.length) {
        result = { status: 'error', message: `Über ${formatDistance(CONFIG.orsMaxMeters)} ist keine Wegenetz-Berechnung möglich.`, final: true };
    } else {
        refresh(search);
        try {
            const data = await fetchIsochrones(search.point, search.mode, meters);
            const start = data.features[0].properties.center;
            result = { status: 'ok', data, skipped: search.rings.length - meters.length, snap: start ? distanceMeters(search.point, { lat: start[1], lng: start[0] }) : 0 };
        } catch (e) {
            result = { status: 'error', message: e.message };
        }
    }
    if (search.network !== run || !state.searches.includes(search)) return; // inzwischen neu berechnet oder gelöscht
    search.network = result;
    refresh(search);
    if (result.status === 'error') showStatus(`Suchgebiet ${search.id}: nur Luftlinie. ${result.message}`, 'error');
}

function refresh(search) {
    drawSearch(search);
    renderSearches();
    saveSession();
}

function replaceLayer(key, layer) {
    drawn.get(key)?.remove();
    drawn.delete(key);
    if (layer) drawn.set(key, layer.addTo(map));
}

function drawSearch(s) {
    if (s.hidden) {
        replaceLayer(s, null);
        return;
    }
    const group = L.layerGroup(), shown = s.rings.filter(r => !r.hidden).reverse(); // außen zuerst, damit innen oben liegt
    const areaOf = r => s.network.data?.features.find(f => f.properties.value === Math.round(r.meters));
    const fillOpacity = shown.length > 1 ? 0.13 : 0.16;
    for (const r of shown) {
        const color = ringColor(s, r), area = areaOf(r);
        if (area) L.geoJSON(area, { interactive: false, attribution: '&copy; <a href="https://openrouteservice.org">openrouteservice.org</a> by HeiGIT', style: { color, weight: 2, fillOpacity } }).addTo(group);
        const line = { radius: r.meters, interactive: false };
        L.circle(s.point, { ...line, color: '#fff', weight: r.main ? 6 : 4, opacity: 0.8, fill: false }).addTo(group); // heller Rand für Satellitenbilder
        L.circle(s.point, { ...line, color, weight: r.main ? 3 : 2, dashArray: '8 6', fill: !area, fillOpacity }).addTo(group);
        L.tooltip({ permanent: true, direction: 'center', className: 'ring-label' })
            .setLatLng(destination(s.point, 0, r.meters)).setContent(`${ringLabel(r)} · ${formatDistance(r.meters)}`).addTo(group);
    }
    if (s.ringKind !== 'stats') {
        L.marker(s.point, { icon: pinIcon('start', s.color, `Suchgebiet ${s.id}`), alt: `Suchgebiet ${s.id}` }).bindPopup(() => el('div', { className: 'menu' },
            el('strong', { textContent: `Suchgebiet ${s.id}` }), el('span', { textContent: toMgrs(s.point.lat, s.point.lng) || wgsText(s.point) }),
            button('Ändern oder verschieben', () => { map.closePopup(); editSearch(s); }),
            button('+ Neues Suchgebiet hier', () => { map.closePopup(); pickPoint(s.point); }),
            button('Koordinaten kopieren', () => copyPoint(s.point)))).addTo(group);
    }
    replaceLayer(s, group);
}

const zoomTo = s => map.fitBounds(L.latLng(s.point).toBounds(2 * Math.max(...s.rings.map(r => r.meters))), { padding: [24, 24] });

function networkNote(s) {
    const n = s.network;
    if (n.status === 'loading') return el('p', { className: 'note', textContent: 'Wegenetz wird berechnet …' });
    if (n.status === 'error') {
        return el('div', { className: 'note error' }, el('strong', { textContent: 'Nur Luftlinie, ohne Wegenetz. ' }), n.message,
            n.final ? null : button('Erneut versuchen', () => loadNetwork(s)));
    }
    if (n.skipped) return el('p', { className: 'note warn', textContent: `Ringe über ${formatDistance(CONFIG.orsMaxMeters)} nur als Luftlinie.` });
    if (n.snap > 100) return el('p', { className: 'note warn', textContent: `Der nächste bekannte Weg beginnt ${formatDistance(n.snap)} vom Ausgangspunkt entfernt.` });
    return null;
}

function updateAge(card) {
    const s = card.search, stats = s.ringKind === 'stats', grown = !stats && Date.now() - s.calculatedAt >= 60000;
    card.querySelector('.age').textContent = stats ? 'So weit vom Ort wurden Vermisste gefunden, unabhängig von der Zeit.'
        : `Stand ${clock(s.calculatedAt)}, gesehen ${clock(s.seenAt)}.` + (grown ? ` Jetzt wären es ${formatDistance(travelMeters(s.speed, (Date.now() - s.seenAt) / 60000))}.` : '');
    card.querySelector('.update').hidden = !grown;
}

function colorControls(s, card) {
    const paint = () => {
        drawSearch(s);
        card.style.setProperty('--c', s.color);
        card.querySelectorAll('tbody .dot').forEach((dot, i) => { dot.style.background = ringColor(s, s.rings[i]); });
    };
    const picker = (label, key) => el('label', { className: 'color' }, el('input', { type: 'color', value: s[key], oninput: e => { s[key] = e.target.value; paint(); }, onchange: saveSession }), label);
    const outer = el('span', {});
    const toggle = el('input', { type: 'checkbox', checked: !!s.colorEnd, onchange: () => {
        s.colorEnd = toggle.checked ? '#ffd000' : null;
        outer.replaceChildren(...(s.colorEnd ? [picker('außen', 'colorEnd')] : []));
        paint();
        saveSession();
    } });
    if (s.colorEnd) outer.append(picker('außen', 'colorEnd'));
    return el('div', { className: 'colors' }, picker('Farbe', 'color'), s.rings.length > 1 ? el('label', { className: 'check' }, toggle, el('span', { textContent: 'Verlauf' })) : null, outer);
}

function renderSearches() {
    $('searches-section').hidden = !state.searches.length;
    $('no-result').hidden = !!state.searches.length;
    updateActions();
    $('searches').replaceChildren(...[...state.searches].reverse().map(s => {
        const stats = s.ringKind === 'stats';
        const areaOf = r => s.network.data?.features.find(f => f.properties.value === Math.round(r.meters))?.properties.area;
        const card = el('li', { className: 'card' });
        const rows = s.rings.map(r => {
            const dot = el('i', { className: 'dot' });
            dot.style.background = ringColor(s, r);
            const box = el('input', { type: 'checkbox', checked: !r.hidden, ariaLabel: `Ring ${ringLabel(r)} anzeigen`, onchange: () => { r.hidden = !box.checked; drawSearch(s); saveSession(); } });
            return el('tr', { className: r.main ? 'main' : '' },
                el('th', { scope: 'row' }, el('label', { className: 'ring' }, s.rings.length > 1 ? box : null, dot, ringLabel(r))),
                el('td', { textContent: formatDistance(r.meters) }),
                stats ? null : el('td', { textContent: areaOf(r) ? `${(areaOf(r) / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km²` : '–' }));
        });
        const hide = button(s.hidden ? 'Einblenden' : 'Ausblenden', () => {
            s.hidden = !s.hidden;
            hide.textContent = s.hidden ? 'Einblenden' : 'Ausblenden';
            card.classList.toggle('is-hidden', s.hidden);
            drawSearch(s);
            saveSession();
        });
        card.append(...[
            el('h3', { textContent: stats ? `Suchgebiet ${s.id}: Statistik` : `Suchgebiet ${s.id}` }),
            el('p', { className: 'hint', textContent: describe(s) }),
            el('table', {}, el('thead', {}, el('tr', {}, ...(stats ? ['Gefunden', 'Innerhalb'] : ['Nach', 'Luftlinie', 'Fläche']).map(t => el('th', { scope: 'col', textContent: t })))), el('tbody', {}, ...rows)),
            networkNote(s),
            el('p', { className: 'hint age' }),
            button('Auf jetzt aktualisieren', () => calculate(s), { className: 'btn small update' }),
            colorControls(s, card),
            el('div', { className: 'actions' },
                button('Zeigen', () => { if (s.hidden) hide.click(); setSheet(false); map.invalidateSize({ pan: false }); zoomTo(s); }),
                hide,
                stats ? null : button('Ändern', () => editSearch(s)),
                stats ? null : button('Teilen', () => share(s)),
                button('Löschen', () => removeSearch(s), { ariaLabel: `Suchgebiet ${s.id} löschen` }))
        ].filter(Boolean));
        card.classList.toggle('is-hidden', s.hidden);
        card.style.setProperty('--c', s.color);
        card.search = s;
        updateAge(card);
        return card;
    }));
    renderPlaces();
    renderPois();
}

function editSearch(s) {
    fillForm(s);
    setPoint(s.point);
    updateEstimate();
    setEditing(s);
    openTab('search');
    setSheet(true);
}

function removeSearch(s) {
    const index = state.searches.indexOf(s);
    state.searches.splice(index, 1);
    replaceLayer(s, null);
    clearPois();
    if (editing === s) selectLast();
    renderSearches();
    saveSession();
    showStatus(`Suchgebiet ${s.id} gelöscht.`, 'info', undoButton(() => { state.searches.splice(index, 0, s); refresh(s); }));
}

setInterval(() => {
    updateSummary();
    if (!$('places').contains(document.activeElement)) renderPlaces(); // Tastaturfokus nicht verlieren
    document.querySelectorAll('#searches .card').forEach(updateAge);
}, 30000);

/* ---------- Teilen ---------- */

// Hinter dem # stehen die Daten nur im Link: der Webserver sieht den Suchort nicht
function shareUrl(s) {
    const params = new URLSearchParams({ p: `${s.point.lat.toFixed(5)},${s.point.lng.toFixed(5)}`, m: s.mode, v: s.speed, r: s.ringKind, n: +s.useNetwork, s: Math.round(s.seenAt / 60000), c: s.color.slice(1) });
    if (s.colorEnd) params.set('e', s.colorEnd.slice(1));
    return `${location.href.split('#')[0]}#${params}`;
}

async function share(s) {
    const url = shareUrl(s);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ title: `Suchgebiet ${s.id}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    copy(url, 'Link kopiert. Er enthält den Suchort.');
}

function readShared() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('p')) return;
    history.replaceState(null, '', location.href.split('#')[0]);
    const [lat, lng] = q.get('p').split(',').map(Number), speed = +q.get('v');
    const seenAt = +q.get('s') * 60000, age = Date.now() - seenAt;
    const ok = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && speed > 0 && speed <= 200 && age >= 60000 && age <= MAX_AGE && Object.hasOwn(MODES, q.get('m')) && RING_KINDS.includes(q.get('r'));
    const color = key => /^[0-9a-f]{6}$/i.test(q.get(key)) ? '#' + q.get(key) : null;
    if (!ok) {
        showStatus('Der geteilte Link ist beschädigt oder älter als 30 Tage.', 'error');
        return;
    }
    const input = { point: { lat, lng }, mode: q.get('m'), speed, seenAt, ringKind: q.get('r'), useNetwork: q.get('n') === '1' };
    fillForm(input);
    setPoint(input.point);
    addSearch({ ...input, ...(color('c') && { color: color('c') }), colorEnd: color('e') });
    openTab('result');
}

/* ---------- Orte einblenden (nur auf Wunsch) ---------- */

const pois = { active: new Map(), layer: L.layerGroup().addTo(map) }; // Gruppe -> { items } oder {} während des Ladens
const poiSearch = () => state.searches.findLast(s => s.ringKind !== 'stats') || state.searches.at(-1);
const poiReach = s => Math.min(s.rings.find(r => r.main).meters, CONFIG.poiMaxMeters);

const poiButtons = Object.entries(POI_GROUPS).map(([key, group]) => {
    const icon = el('i', { innerHTML: glyphSvg(key) });
    icon.style.background = group.color;
    return el('button', { type: 'button', value: key, onclick: () => togglePois(key) }, icon, el('span', { textContent: group.name }));
});
$('poi-groups').append(...poiButtons);

function clearPois() {
    pois.active.clear();
    renderPois();
}

async function togglePois(key) {
    if (pois.active.delete(key)) {
        renderPois();
        return;
    }
    const search = poiSearch(), entry = {}, meters = poiReach(search);
    pois.active.set(key, entry);
    renderPois();
    try {
        const result = await fetchPois(search.point, meters, key);
        // Haltestellen stehen in OSM je Richtung einzeln: gleicher Name in der Nähe zählt einmal
        entry.items = result.pois.map(p => ({ ...p, distance: distanceMeters(search.point, p) })).sort((a, b) => a.distance - b.distance)
            .filter((p, i, all) => !p.name || !all.slice(0, i).some(q => q.name === p.name && q.type === p.type && distanceMeters(p, q) < 150));
        entry.truncated = result.truncated;
    } catch (e) {
        if (pois.active.get(key) !== entry) return; // inzwischen abgewählt
        pois.active.delete(key);
        showStatus(`${POI_GROUPS[key].name} konnte nicht geladen werden. ${e.message} Das heißt nicht, dass es dort nichts gibt.`, 'error', button('Erneut versuchen', () => { showStatus(''); togglePois(key); }));
    }
    renderPois();
}

function renderPois() {
    const search = poiSearch();
    $('pois-hint').textContent = !search ? 'Zuerst ein Suchgebiet berechnen.' : `Im Umkreis von ${formatDistance(poiReach(search))} um Suchgebiet ${search.id}. Quelle: OpenStreetMap, nicht immer vollständig.`;
    for (const b of poiButtons) {
        const entry = pois.active.get(b.value);
        b.disabled = !search;
        b.ariaPressed = !!entry;
        b.ariaBusy = !!entry && !entry.items;
    }
    $('pois-found').replaceChildren(...[...pois.active].map(([key, { items, truncated }]) => {
        const name = POI_GROUPS[key].name, near = items?.[0];
        return el('li', { textContent: !items ? `${name}: wird geladen …` : !near ? `${name}: keine Treffer` : `${name}: ${items.length}${truncated ? ' (unvollständig, zu viele Treffer)' : ''}, am nächsten ${near.name || near.type} (${formatDistance(near.distance)})` });
    }));
    drawPois();
}

// Pins nur, wo Platz ist, nächste zuerst. Der Rest bleibt als kleiner Punkt sichtbar und wird beim Hineinzoomen zum Pin.
function drawPois() {
    pois.layer.clearLayers();
    const items = [...pois.active.values()].flatMap(e => e.items || []).sort((a, b) => a.distance - b.distance);
    const taken = [...state.searches.map(s => s.point), state.point].filter(Boolean).map(p => map.latLngToLayerPoint(p));
    for (const p of items) {
        const at = map.latLngToLayerPoint(p), { color } = POI_GROUPS[p.group];
        const room = taken.every(t => Math.abs(t.x - at.x) >= 32 || Math.abs(t.y - at.y) >= 40);
        if (room) taken.push(at);
        const marker = room ? L.marker(p, { icon: pinIcon(p.group, color), alt: p.name || p.type }) : L.circleMarker(p, { radius: 4, color: '#fff', weight: 1, fillColor: color, fillOpacity: 1, bubblingMouseEvents: false });
        marker.bindPopup(() => el('div', { className: 'menu' }, el('strong', { textContent: p.name || p.type }), el('span', { textContent: `${p.type}, ${formatDistance(p.distance)} entfernt` }), el('span', { textContent: toMgrs(p.lat, p.lng) || wgsText(p) }), button('Koordinaten kopieren', () => copyPoint(p)))).addTo(pois.layer);
    }
}
map.on('zoomend', drawPois);

/* ---------- Person und Statistik ---------- */

const FIELDS = ['group', 'mobility', 'terrain', 'notes'];
$('group').append(...Object.entries(GROUPS).map(([value, g]) => el('option', { value, textContent: g.name })));
$('terrain').append(...Object.entries(TERRAINS).map(([value, textContent]) => el('option', { value, textContent })));
$('flags').append(...Object.entries(FLAGS).map(([value, name]) => el('label', { className: 'check' }, el('input', { type: 'checkbox', name: 'flag', value }), el('span', { textContent: name }))));

function fillPersonForm() {
    FIELDS.forEach(f => { $(f).value = state.person[f]; });
    $('age').value = state.person.age ?? '';
    document.querySelectorAll('[name="flag"]').forEach(b => { b.checked = state.person.flags.includes(b.value); });
}
$('person-form').addEventListener('submit', e => e.preventDefault());
$('person-form').addEventListener('input', () => {
    FIELDS.forEach(f => { state.person[f] = $(f).value; });
    state.person.age = $('age').validity.valid && $('age').value ? +$('age').value : null;
    state.person.flags = [...document.querySelectorAll('[name="flag"]:checked')].map(b => b.value);
    updateEstimate();
    updateSummary();
    renderStats();
    saveSession();
});

function renderStats() {
    const { group, terrain } = state.person, stats = groupStats(group, terrain), box = $('stats');
    box.hidden = !GROUPS[group]?.terrain;
    if (box.hidden) return;
    if (!stats) {
        box.replaceChildren(el('summary', { textContent: `Erfahrungswerte: ${GROUPS[group].name}` }), el('p', { className: 'hint', textContent: 'Unter „Angaben zur Person“ die Umgebung am letzten Ort wählen, dann erscheinen Entfernungen und typische Fundorte.' }));
        return;
    }
    const [low, , high] = stats.distance, km = d => formatDistance(d[1] * 1000);
    const places = Object.entries(stats.places).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    box.replaceChildren(
        el('summary', { textContent: `Erfahrungswerte: ${GROUPS[group].name}` }),
        el('p', { textContent: `${low[0]} % wurden innerhalb von ${km(low)} gefunden, ${high[0]} % innerhalb von ${km(high)}. Die übrigen ${100 - high[0]} % waren weiter weg.` }),
        el('h3', { textContent: `Fundorte (${TERRAINS[terrain]})` }),
        el('ul', { className: 'bars' }, ...places.map(([key, value]) => {
            const bar = el('i', {});
            bar.style.width = `${value}%`;
            return el('li', {}, el('span', { textContent: FIND_PLACES[key] }), el('b', { textContent: `${value} %` }), bar);
        })),
        el('p', { className: 'hint' }, `${GROUPS[group].n} britische Einsätze, nicht direkt auf Deutschland übertragbar. Quelle: `, el('a', { href: 'https://tcsr.org.uk/media/kushuk1a/uk-missing-person-behaviour-study-2011.pdf', target: '_blank', rel: 'noopener', textContent: 'UK Missing Person Behaviour Study 2011' })),
        button('Entfernungen als Ringe zeigen', () => {
            const point = state.point || poiSearch()?.point;
            if (!point) {
                showStatus('Zuerst den letzten Ort wählen.', 'warn');
                return;
            }
            addSearch({ point, mode: 'walking', speed: +$('speed').value || 5, seenAt: null, ringKind: 'stats', group, terrain, useNetwork: false, colorEnd: '#ffd000' });
            setSheet(false);
        }));
}

// Entfernung zum Ausgangspunkt und frühestmögliche Ankunft auf direktem Weg
function placeInfo(place) {
    const search = state.searches.findLast(s => s.ringKind !== 'stats'), origin = search?.point || state.point;
    if (!origin) return '';
    const meters = distanceMeters(origin, place), speed = search?.speed || +$('speed').value;
    if (!(speed > 0)) return formatDistance(meters);
    const needed = meters / (speed * 1000) * 60, elapsed = search ? (Date.now() - search.seenAt) / 60000 : null;
    return `${formatDistance(meters)}, frühestens nach ${formatDuration(Math.max(1, needed))}${elapsed === null ? '' : elapsed >= needed ? ', schon erreichbar' : ', noch nicht erreichbar'}`;
}

function renderPlaces() {
    $('places').replaceChildren(...state.markers.filter(m => m.place).map(m => el('li', {}, markerLink(m, `${m.type}: ${m.note}`, placeInfo(m)), deleteMarker(m))));
}
$('place-form').addEventListener('submit', e => {
    e.preventDefault();
    findPlace($('place-q').value, $('place-results'), p => {
        addMarker({ lat: p.lat, lng: p.lng, type: $('place-type').value, note: (p.name || wgsText(p)).split(',').slice(0, 2).join(','), place: true });
        $('place-q').value = '';
    });
});

$('briefing').addEventListener('click', () => {
    const p = state.person, lines = [`LAGE ${new Date().toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`];
    const about = [GROUPS[p.group]?.name, p.age && `${p.age} Jahre`, p.mobility !== 'normal' && $('mobility').selectedOptions[0].text, ...p.flags.map(f => FLAGS[f])].filter(Boolean);
    if (about.length) lines.push(`Person: ${about.join(', ')}`);
    if (p.notes.trim()) lines.push(`Hinweise: ${p.notes.trim()}`);
    if (state.weather) lines.push(`Wetter: ${$('point-weather').textContent.replaceAll('\n', ' ')}`);
    for (const s of state.searches) lines.push(`Suchgebiet ${s.id} (${describe(s)}${s.seenAt ? `, gesehen ${clock(s.seenAt)}` : ''}) um ${pointText(s.point)}: ${s.rings.map(r => `${ringLabel(r)} = ${formatDistance(r.meters)}`).join(', ')}`);
    for (const m of state.markers) lines.push(`${m.type}: ${m.note || ''} ${toMgrs(m.lat, m.lng) || wgsText(m)}`);
    copy(lines.join('\n'), 'Lage kopiert. Sie enthält Personendaten.');
});

/* ---------- Markierungen ---------- */

function drawMarker(m) {
    const [glyph, color] = markerStyle(m);
    replaceLayer(m, L.marker(m, { icon: pinIcon(glyph, color, m.note || m.type), alt: m.type }).bindPopup(() => el('div', { className: 'menu' },
        el('strong', { textContent: m.type }), m.note ? el('span', { textContent: m.note }) : null,
        el('span', { textContent: m.place ? placeInfo(m) : `Gesetzt um ${clock(m.time)}` }), el('span', { textContent: toMgrs(m.lat, m.lng) || wgsText(m) }),
        button('Koordinaten kopieren', () => copyPoint(m)), deleteMarker(m))));
}

const markerLink = (m, text, info) => el('button', { type: 'button', className: 'link', onclick: () => { map.setView(m, Math.max(map.getZoom(), 15)); setSheet(false); } }, text, info ? el('small', { textContent: info }) : null);
const deleteMarker = m => button('Löschen', () => {
    state.markers = state.markers.filter(x => x !== m);
    replaceLayer(m, null);
    renderMarkers();
    saveSession();
    showStatus(`${m.type} gelöscht.`, 'info', undoButton(() => { state.markers.push(m); drawMarker(m); renderMarkers(); saveSession(); }));
}, { ariaLabel: `${m.type} löschen` });

function renderMarkers() {
    $('markers').replaceChildren(...state.markers.filter(m => !m.place).map(m => el('li', {}, markerLink(m, `${clock(m.time)} ${m.type}${m.note ? ': ' + m.note : ''}`), deleteMarker(m))));
    renderPlaces();
}

function addMarker(input) {
    const marker = { ...input, time: Date.now() };
    state.markers.push(marker);
    drawMarker(marker);
    renderMarkers();
    saveSession();
}

/* ---------- Dateien ---------- */

$('export').addEventListener('click', () => {
    if (!state.searches.length && !state.markers.length) {
        showStatus('Noch nichts zu exportieren. Zuerst ein Suchgebiet berechnen.', 'warn');
        return;
    }
    const filename = `Suchradien-${localInput(Date.now()).replace(/[T:]/g, '-')}.kml`;
    download(buildKml(state.searches, state.markers), filename);
    showStatus(`${filename} gespeichert.`);
});

function addFileLayer(text, name, visible = true) {
    const color = COLORS[(state.layers.length + 1) % COLORS.length];
    const layer = L.geoJSON(parseGeoFile(text), {
        style: { color, weight: 3, fillOpacity: 0.15, bubblingMouseEvents: false },
        pointToLayer: (f, latlng) => L.circleMarker(latlng, { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1, bubblingMouseEvents: false }),
        onEachFeature: (f, l) => l.bindPopup(() => el('div', {}, el('strong', { textContent: f.properties.name }), f.properties.description ? el('p', { textContent: f.properties.description }) : null))
    });
    if (visible) layer.addTo(map);
    state.layers.push({ name, color, layer });
    renderLayers();
    return layer;
}

function renderLayers() {
    $('layers').replaceChildren(...state.layers.map(entry => {
        const box = el('input', { type: 'checkbox', checked: map.hasLayer(entry.layer), onchange: () => box.checked ? entry.layer.addTo(map) : entry.layer.remove() });
        const dot = el('i', { className: 'dot' });
        dot.style.background = entry.color;
        return el('li', {}, el('label', { className: 'check' }, box, dot, el('span', { textContent: entry.name })),
            button('Entfernen', () => { entry.layer.remove(); state.layers = state.layers.filter(x => x !== entry); renderLayers(); }, { ariaLabel: `${entry.name} entfernen` }));
    }));
}

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
    const files = [...e.target.files], failed = [];
    for (const file of files) {
        try {
            map.fitBounds(addFileLayer(await file.text(), file.name).getBounds(), { padding: [24, 24], maxZoom: 16 });
        } catch (err) {
            failed.push(`${file.name}: ${err.message}`);
        }
    }
    e.target.value = '';
    showStatus(failed.length ? failed.join(' ') : `${files.length === 1 ? files[0].name : files.length + ' Dateien'} geöffnet.`, failed.length ? 'error' : 'info');
});

for (const { name, url, visible } of CONFIG.permanentLayers) {
    request(url, {}, 20000, name).then(r => {
        if (!r.ok) throw new Error(`Fehler ${r.status}.`);
        return r.text();
    }).then(text => addFileLayer(text, name, visible)).catch(e => showStatus(`Layer „${name}“ fehlt: ${e.message}`, 'error'));
}

/* ---------- Alles löschen (mit Rückfrage im Knopf) ---------- */

let confirmTimer;
function resetClear() {
    clearTimeout(confirmTimer);
    $('clear-all').textContent = 'Alles löschen';
    $('clear-all').classList.remove('confirm');
}
$('clear-all').addEventListener('click', () => {
    if (!$('clear-all').classList.contains('confirm')) {
        $('clear-all').textContent = 'Wirklich löschen? Nochmals tippen';
        $('clear-all').classList.add('confirm');
        confirmTimer = setTimeout(resetClear, 4000);
        return;
    }
    resetClear();
    clearPois();
    [...drawn.keys()].forEach(key => replaceLayer(key, null));
    state.layers.forEach(l => l.layer.remove());
    weatherPoint = null;
    Object.assign(state, { point: null, weather: null, searches: [], markers: [], layers: [], person: emptyPerson(), nextId: 1 });
    clearPoint();
    openTab('search');
    speedIsManual = false;
    fillPersonForm(); updateEstimate(); renderStats();
    renderSearches(); renderMarkers(); renderLayers(); updateSummary(); saveSession();
    showStatus('Alles gelöscht.');
});

/* ---------- Vollbild ---------- */

$('fullscreen').hidden = !document.fullscreenEnabled;
$('fullscreen').addEventListener('click', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());

/* ---------- Start ---------- */

setTimeKind();
const session = recall('sessionStorage', 'suchradien');
if (session) {
    Object.assign(state, session);
    state.searches.forEach(s => { drawSearch(s); if (s.network.status === 'loading') loadNetwork(s); });
    state.markers.forEach(drawMarker);
    selectLast();
}
fillPersonForm();
renderStats();
renderSearches();
renderMarkers();
updateEstimate();
if (state.searches.length) openTab('result');
readShared();
window.addEventListener('hashchange', readShared);
updateSummary();
