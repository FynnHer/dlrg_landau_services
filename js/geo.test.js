// node js/geo.test.js
const assert = require('node:assert');
const g = require('./geo.js');
const near = (p, lat, lng, tol = 2) => {
    assert(p, 'nicht erkannt');
    const d = g.distanceMeters(p, { lat, lng });
    assert(d <= tol, `${d.toFixed(1)} m daneben`);
};

assert.equal(g.travelMeters(5, 30), 2500);
assert.deepEqual(g.ringTimes(30, 'ahead').map(r => [r.minutes, r.main]), [[30, true], [60, false], [90, false]]);
assert.deepEqual(g.ringTimes(90, 'thirds').map(r => r.minutes), [30, 60, 90]);
assert.equal(g.mixColor('#ff0000', '#ffff00', 0), '#ff0000');
assert.equal(g.mixColor('#ff0000', '#ffff00', 1), '#ffff00');
assert.equal(g.mixColor('#000000', '#0a0204', 0.5), '#050102');
assert.equal(g.formatDuration(119.7), '2 Std.');
assert.equal(g.formatDuration(95), '1 Std. 35 Min.');
assert.equal(g.formatDistance(2500), '2,50 km');

const c = { lat: 49.19831, lng: 8.06911 };
for (const [lng, lat] of g.circleRing(c, 2500)) assert(Math.abs(g.distanceMeters(c, { lat, lng }) - 2500) < 0.01);

for (const text of ['49.19831, 8.06911', '49,19831 8,06911', '49.19831;8.06911', 'N49.19831 E8.06911', '49.19831° N, 8.06911° O',
    `49°11'53.9"N 8°04'08.8"E`, `N 49°11.899' E 8°4.147'`, `49° 11' 53,9" N, 8° 4' 8,8" O`, g.toMgrs(c.lat, c.lng), g.toMgrs(c.lat, c.lng).replace(/ /g, '')]) {
    near(g.parseCoordinates(text), c.lat, c.lng, 3);
}
near(g.parseCoordinates('-33.8568, 151.2153'), -33.8568, 151.2153);
near(g.parseCoordinates('33.8568 S 151.2153 E'), -33.8568, 151.2153);
for (const text of ['Hauptstraße 12, 76829 Landau', '76829 Landau', '12 14', '8.06911 E 49.19831 N', `49°71'00"N 8°04'00"E`, '95.1, 8.2', '32U MV 123', '']) {
    assert.equal(g.parseCoordinates(text), null, text);
}
for (let i = 0; i < 5000; i++) {
    const lat = Math.random() * 163 - 79.5, lng = Math.random() * 359.9 - 179.95;
    near(g.fromMgrs(g.toMgrs(lat, lng)), lat, lng);
}
console.log('geo: ok');
