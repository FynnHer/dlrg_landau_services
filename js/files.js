// KML-Export sowie Import von KML und GPX

const escapeXml = s => String(s).replace(/[<>&'"]/g, c => `&#${c.charCodeAt(0)};`);
const ringName = r => r.percent ? `${r.percent} % der Fälle` : formatDuration(r.minutes);
const kmlColor = (hex, alpha) => alpha + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3); // aabbggrr

function kmlGeometry(g) {
    const coords = ring => ring.map(c => `${c[0]},${c[1]},0`).join(' ');
    if (g.type === 'Point') return `<Point><coordinates>${coords([g.coordinates])}</coordinates></Point>`;
    if (g.type === 'MultiPolygon') return `<MultiGeometry>${g.coordinates.map(p => kmlGeometry({ type: 'Polygon', coordinates: p })).join('')}</MultiGeometry>`;
    if (g.type !== 'Polygon') return '';
    const [outer, ...holes] = g.coordinates.map(r => `<LinearRing><coordinates>${coords(r)}</coordinates></LinearRing>`);
    return `<Polygon><outerBoundaryIs>${outer}</outerBoundaryIs>${holes.map(h => `<innerBoundaryIs>${h}</innerBoundaryIs>`).join('')}</Polygon>`;
}

function buildKml(searches, markers) {
    const placemark = (name, description, geometry, style = '') =>
        `<Placemark><name>${escapeXml(name)}</name><description>${escapeXml(description)}</description>${style}${kmlGeometry(geometry)}</Placemark>`;
    const point = p => ({ type: 'Point', coordinates: [p.lng, p.lat] });

    const folders = searches.map(s => {
        const style = (ring, fill) => { const c = ringColor(s, ring); return `<Style><LineStyle><color>${kmlColor(c, 'ff')}</color><width>3</width></LineStyle><PolyStyle><color>${kmlColor(c, fill)}</color></PolyStyle></Style>`; };
        const info = `${describe(s)}, berechnet ${new Date(s.calculatedAt).toLocaleString('de-DE')}`;
        const items = [placemark(`Suchgebiet ${s.id}: Ausgangspunkt`, info, point(s.point))];
        for (const r of s.rings) {
            items.push(placemark(`Suchgebiet ${s.id}: ${ringName(r)} Luftlinie`, `${info}, Radius ${formatDistance(r.meters)}`,
                { type: 'Polygon', coordinates: [circleRing(s.point, r.meters)] }, style(r, '00')));
        }
        for (const f of s.network.data?.features || []) {
            const ring = s.rings.find(r => Math.round(r.meters) === Math.round(f.properties.value));
            items.push(placemark(`Suchgebiet ${s.id}: ${ring ? ringName(ring) : formatDistance(f.properties.value)} über Wege`, info, f.geometry, style(ring || s.rings[0], '40')));
        }
        return `<Folder><name>Suchgebiet ${s.id}</name>${items.join('\n')}</Folder>`;
    });
    if (markers.length) {
        folders.push(`<Folder><name>Markierungen</name>${markers.map(m =>
            placemark(m.note ? `${m.type}: ${m.note}` : m.type, new Date(m.time).toLocaleString('de-DE'), point(m))).join('\n')}</Folder>`);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Suchradien</name>\n${folders.join('\n')}\n</Document></kml>`;
}

function download(text, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/vnd.google-earth.kml+xml' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function parseGeoFile(text) {
    const xml = new DOMParser().parseFromString(text, 'text/xml');
    if (xml.querySelector('parsererror')) throw new Error('keine gültige KML- oder GPX-Datei.');
    const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
    const textOf = (node, name) => all(node, name)[0]?.textContent.trim() || '';
    const valid = c => Number.isFinite(c[0]) && Number.isFinite(c[1]);
    const features = [];
    const add = (name, description, type, coordinates) => features.push({ type: 'Feature', properties: { name, description }, geometry: { type, coordinates } });

    if (xml.documentElement.localName === 'gpx') {
        const coords = nodes => nodes.map(n => [parseFloat(n.getAttribute('lon')), parseFloat(n.getAttribute('lat'))]).filter(valid);
        for (const w of all(xml, 'wpt')) coords([w]).forEach(c => add(textOf(w, 'name') || 'Wegpunkt', textOf(w, 'desc'), 'Point', c));
        for (const t of [...all(xml, 'trk'), ...all(xml, 'rte')]) {
            const lines = t.localName === 'rte' ? [all(t, 'rtept')] : all(t, 'trkseg').map(s => all(s, 'trkpt'));
            lines.map(coords).filter(l => l.length > 1).forEach(l => add(textOf(t, 'name') || 'Track', textOf(t, 'desc'), 'LineString', l));
        }
    } else {
        const coords = node => textOf(node, 'coordinates').split(/\s+/).map(c => c.split(',').slice(0, 2).map(parseFloat)).filter(valid);
        for (const p of all(xml, 'Placemark')) {
            const name = textOf(p, 'name') || 'Ohne Namen';
            // Beschreibungen enthalten oft HTML: nur den Text übernehmen
            const description = new DOMParser().parseFromString(textOf(p, 'description'), 'text/html').body.textContent.trim();
            for (const n of all(p, 'Point')) coords(n).slice(0, 1).forEach(c => add(name, description, 'Point', c));
            for (const n of all(p, 'LineString')) if (coords(n).length > 1) add(name, description, 'LineString', coords(n));
            for (const n of all(p, 'Polygon')) {
                const rings = [...all(n, 'outerBoundaryIs'), ...all(n, 'innerBoundaryIs')].map(coords).filter(r => r.length > 2);
                if (rings.length) add(name, description, 'Polygon', rings);
            }
        }
    }
    if (!features.length) throw new Error('keine Punkte, Linien oder Flächen gefunden.');
    return { type: 'FeatureCollection', features };
}
