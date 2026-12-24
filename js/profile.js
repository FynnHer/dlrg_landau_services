// Personenprofil: Gehtempo und Fundstatistik. Ohne DOM. Test: node js/profile.test.js

/* ---------- Statistik ----------
   UK Missing Person Behaviour Study 2011 (Perkins, Roberts, Feeney), Tabellen 7-45 und A8/A10.
   distance: [Prozent der Fälle, km Luftlinie vom Ausgangspunkt], places: Fundorte in Prozent der Fälle. */

const TERRAINS = { urban: 'Ort oder Stadt', farmland: 'Felder und Dörfer', forest: 'Wald', water: 'Am Wasser', open: 'Offenes Gelände, Berge' };
const FIND_PLACES = {
    building: 'Gebäude, Schuppen, Garagen', travel: 'Wege und Straßen', trees: 'Wald und Waldrand',
    water: 'Wasser und Ufer', linear: 'Gräben, Bäche, Zäune, Hecken', open: 'Offenes Gelände'
};

const dementiaOther = { n: 30, distance: [[40, 1.0], [60, 2.0], [80, 2.5]], places: { open: 29, linear: 21, trees: 21, water: 18, building: 7, travel: 4 } };
const childOther = { distance: [[20, 0.5], [50, 1.1], [80, 5.0]], places: { building: 33, travel: 33, trees: 12, open: 12, water: 7, linear: 2 } };
const despondent = places => ({ distance: [[20, 0.22], [50, 1.0], [80, 5.4]], places });
const mental = places => ({ distance: [[20, 0.38], [50, 1.0], [80, 7.8]], places });
const developmental = places => ({ distance: [[40, 0.76], [60, 2.6], [80, 10]], places });
const mentalOther = mental({ travel: 41, building: 15, open: 15, trees: 12, linear: 9, water: 9 });
const developmentalOther = developmental({ building: 32, trees: 28, travel: 16, water: 12, linear: 8, open: 4 });
const walker = { distance: [[20, 0.7], [50, 3.0], [80, 6.1]], places: { open: 46, travel: 22, building: 20, linear: 8, trees: 2, water: 1 } }; // Männer, dort größere Entfernungen

const GROUPS = {
    dementia: { name: 'Demenz', n: 194, terrain: {
        urban: { distance: [[20, 0.3], [50, 1.7], [80, 5.0]], places: { travel: 36, building: 30, linear: 17, open: 11, water: 4, trees: 1 } },
        farmland: { distance: [[20, 0.5], [50, 1.2], [80, 5.2]], places: { travel: 33, linear: 23, building: 22, open: 13, trees: 7, water: 2 } },
        forest: dementiaOther, water: dementiaOther, open: dementiaOther } },
    child: { name: 'Kind oder Jugendliche/r', n: 113, terrain: {
        urban: { ...childOther, places: { building: 71, travel: 11, open: 9, linear: 4, trees: 2, water: 0 } },
        farmland: { distance: [[40, 0.5], [60, 0.7], [80, 2.0]], places: { building: 52, trees: 20, travel: 8, open: 8, linear: 8, water: 4 } },
        forest: childOther, water: childOther, open: childOther } },
    despondent: { name: 'Seelische Krise, Suizidgefahr', n: 457, terrain: {
        urban: despondent({ building: 48, water: 20, travel: 14, trees: 8, open: 7, linear: 3 }),
        farmland: despondent({ building: 39, travel: 21, trees: 13, open: 10, water: 9, linear: 6 }),
        forest: despondent({ trees: 64, building: 13, travel: 11, water: 6, open: 4, linear: 1 }),
        water: despondent({ water: 55, building: 15, trees: 10, linear: 10, travel: 5, open: 3 }),
        open: despondent({ travel: 26, building: 18, trees: 18, open: 16, water: 12, linear: 11 }) } },
    mental: { name: 'Psychische Erkrankung', n: 63, terrain: {
        urban: mental({ building: 58, travel: 16, open: 5, trees: 5, linear: 5, water: 5 }),
        farmland: mentalOther, forest: mentalOther, water: mentalOther, open: mentalOther } },
    developmental: { name: 'Geistige Behinderung, Autismus', n: 37, terrain: {
        urban: developmental({ building: 58, travel: 17, trees: 8, water: 0, linear: 0, open: 0 }),
        farmland: developmentalOther, forest: developmentalOther, water: developmentalOther, open: developmentalOther } },
    walker: { name: 'Allein wandernd', n: 132, terrain: { urban: walker, farmland: walker, forest: walker, water: walker, open: walker } },
    other: { name: 'Andere oder unbekannt' }
};

const groupStats = (group, terrain) => GROUPS[group]?.terrain?.[terrain] || null;
const statRings = stats => stats.distance.map(([percent, km]) => ({ percent, meters: km * 1000, main: percent === 80 }));

/* ---------- Gehtempo ---------- */

// Gupta, Li & Fernie 2008: gemessen von -15 bis 25 °C, darüber geschätzt
const TEMPERATURE_SPEED = [[-15, 1.43], [-5, 1.44], [5, 1.35], [15, 1.23], [25, 1.28], [35, 1.10]];

function temperatureSpeed(t) {
    const table = TEMPERATURE_SPEED, last = table.length - 1;
    if (t <= table[0][0]) return table[0][1];
    if (t >= table[last][0]) return table[last][1];
    const i = table.findIndex(([limit]) => t < limit);
    const [t0, v0] = table[i - 1], [t1, v1] = table[i];
    return v0 + (t - t0) / (t1 - t0) * (v1 - v0);
}

// rain: 0 trocken, 1 leicht, 2 stark, 3 Schnee/Eis. Ergebnis in m/s mit einer Standardabweichung (0,31 m/s) nach unten und oben.
function walkingSpeed({ temp = 15, wind = 0, rain = 0, age = 35, daytime = 'midday', urgency = 1, dementia = false, mobility = 'normal' }) {
    const base = temperatureSpeed(temp);
    const parts = {
        rain: rain === 3 ? -0.102 : base * [0, -0.04, -0.08][rain],
        wind: wind > 20 ? -0.015 * Math.min((wind - 20) / 10, 3) : 0,
        daytime: { morning: 0, midday: 0, afternoon: 0.02, evening: 0.06, night: -0.08 }[daytime],
        age: age < 20 ? -0.05 : age <= 50 ? 0 : age <= 65 ? -0.07 : -0.15 - 0.003 * (age - 65),
        dementia: dementia ? -0.2 : 0 // Metaanalyse, leichte Demenz: 0,20 m/s langsamer
    };
    const urgencyFactor = [0.92, 1, 1.17][urgency];
    // Gehhilfe: 0,40 statt 0,63 m/s (Studie mit über 90-Jährigen). "Geht langsam" ist eine Annahme.
    const mobilityFactor = { normal: 1, slow: 0.8, aid: 0.63 }[mobility];
    const subtotal = Object.values(parts).reduce((sum, p) => sum + p, base), factor = urgencyFactor * mobilityFactor;
    const limit = v => Math.max(0.2, v);
    return { base, parts, urgencyFactor, mobilityFactor, subtotal, speed: limit(subtotal * factor), slow: limit((subtotal - 0.31) * factor), fast: (subtotal + 0.31) * factor };
}

const daytimeOf = hour => hour >= 23 || hour < 6 ? 'night' : hour < 10 ? 'morning' : hour < 15 ? 'midday' : hour < 18 ? 'afternoon' : 'evening';
const rainLevel = w => w.snow > 0 ? 3 : w.rain > 2.5 ? 2 : w.rain > 0 ? 1 : 0;

function estimateSpeed(person, weather, hour) {
    if (person.mobility === 'wheelchair' || !(person.group || person.age || person.mobility !== 'normal')) return null;
    return walkingSpeed({
        ...(weather && { temp: weather.temp, wind: weather.wind, rain: rainLevel(weather) }),
        age: person.age || undefined, daytime: daytimeOf(hour), dementia: person.group === 'dementia', mobility: person.mobility
    });
}

// Weitere Angaben für den Lagetext
const FLAGS = {
    clothes: 'Zu dünn angezogen', meds: 'Braucht lebenswichtige Medikamente', swim: 'Kann nicht schwimmen', hearing: 'Hört schlecht',
    phone: 'Hat Handy oder Ortungsgerät dabei', transit: 'Nutzt Bus und Bahn', vehicle: 'Fahrrad oder Auto fehlt', before: 'War schon einmal vermisst'
};

if (typeof module !== 'undefined') module.exports = { TERRAINS, FIND_PLACES, GROUPS, FLAGS, groupStats, statRings, walkingSpeed, estimateSpeed };
