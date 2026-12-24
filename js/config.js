const CONFIG = {
    // ACHTUNG: Dieser Schlüssel ist für jeden Besucher sichtbar. Eine statische Seite kann ihn nicht verstecken.
    // Mit einem Proxy: orsUrl auf den Proxy zeigen lassen, orsKey leeren und den alten Schlüssel sperren.
    orsUrl: 'https://api.heigit.org/openrouteservice/v2/isochrones/',
    orsKey: '5b3ce3597851110001cf624859e55459fe6d409fb3727a8b53110187',
    orsMaxMeters: 120000, // Obergrenze der ORS-API
    // z und lz4 sind die beiden Rechner hinter overpass-api.de. Einzeln genannt, damit ein Ausfall den anderen nicht blockiert.
    overpassUrls: [
        'https://z.overpass-api.de/api/interpreter',
        'https://lz4.overpass-api.de/api/interpreter',
        'https://overpass.private.coffee/api/interpreter'
    ],
    poiMaxMeters: 15000,
    poiMaxResults: 3000,
    start: { center: [51.0, 10.3], zoom: 6 },
    // Fest eingebaute Layer, z. B. { name: 'Einsatzgebiet', url: 'layer.kml', visible: true }
    permanentLayers: []
};
