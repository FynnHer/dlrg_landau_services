// node js/profile.test.js
const assert = require('node:assert');
const p = require('./profile.js');

for (const [key, group] of Object.entries(p.GROUPS)) {
    if (!group.terrain) continue;
    for (const terrain of Object.keys(p.TERRAINS)) {
        const { distance, places } = p.groupStats(key, terrain), at = `${key}/${terrain}`;
        const sum = Object.values(places).reduce((a, b) => a + b, 0);
        assert(sum >= 80 && sum <= 103, `${at}: Fundorte ergeben ${sum} %`); // Rest: in der Studie nicht erfasst
        assert.deepEqual(Object.keys(places).sort(), Object.keys(p.FIND_PLACES).sort(), at);
        assert(distance.every(([pc, km], i) => !i || pc > distance[i - 1][0] && km > distance[i - 1][1]), at);
        assert.equal(p.statRings({ distance }).filter(r => r.main).length, 1, at);
    }
}
assert.equal(p.groupStats('other', 'urban'), null);
assert.equal(p.groupStats('dementia', ''), null);

const kmh = x => +(x * 3.6).toFixed(1);
assert.equal(kmh(p.walkingSpeed({}).speed), 4.4); // wie im bisherigen Rechner
assert.equal(kmh(p.walkingSpeed({ temp: -5, wind: 40, rain: 3, daytime: 'afternoon' }).speed), 4.8);
const none = { group: '', age: null, mobility: 'normal', flags: [] };
assert.equal(p.estimateSpeed(none, null, 12), null);
assert.equal(p.estimateSpeed({ ...none, age: 80, mobility: 'wheelchair' }, null, 12), null);
const healthy = p.estimateSpeed({ ...none, age: 80 }, null, 12), dementia = p.estimateSpeed({ ...none, age: 80, group: 'dementia' }, null, 12), aid = p.estimateSpeed({ ...none, age: 80, group: 'dementia', mobility: 'aid' }, null, 12);
assert(healthy.speed > dementia.speed && dementia.speed > aid.speed);
for (const e of [healthy, dementia, aid]) assert(e.slow > 0 && e.slow < e.speed && e.speed < e.fast);

console.log('profile: ok');
