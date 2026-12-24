# Suchradien

Webkarte für die Vermisstensuche: Wie weit kann eine Person seit der letzten Sichtung gekommen sein? Läuft ohne Build-Schritt als statische Seite auf GitHub Pages.

## Funktionen

- **Ausgangspunkt** per Kartenklick, Adresse, GPS oder Koordinaten (UTMREF, UTM, Dezimalgrad, Grad/Minuten/Sekunden)
- **Zeit** als „vor …“ oder als Uhrzeit der letzten Sichtung; der Radius lässt sich auf „jetzt“ aktualisieren
- **Person** (freiwillig): Situation, Alter, Beweglichkeit, Umgebung, Risiken und Gewohnheiten. Daraus entstehen Gehtempo und Erfahrungswerte
- **Wichtige Orte** (frühere Wohnung, Arbeitsplatz …) mit frühester Ankunftszeit
- **Zeitringe**: nur jetzt, Vorausschau (+30/+60 Min.) oder drei Stufen
- **Luftlinie immer sichtbar** (gestrichelt, äußere Grenze), dazu die über Wege erreichbare Fläche
- **Darstellung**: Suchgebiete und einzelne Ringe ausblenden, Farbe und Farbverlauf wählen
- **Orte einblenden** (nur auf Wunsch): Wasser, Rettung & Hilfe, Unterschlupf, Gefahren, Bus & Bahn, Anlaufstellen
- **Markierungen** per Tipp auf die Karte, KML-Export, Import von KML und GPX (z. B. Tracks der Suchtrupps)
- **Wetter** und nächster Sonnenauf-/-untergang am Ausgangspunkt
- **Lage als Text** für Funk, Messenger oder Protokoll kopieren
- **Teilen** eines Suchgebiets per Link

Fällt ein Dienst aus, steht das deutlich in der Oberfläche. Die Luftlinie wird immer im Browser berechnet.

## Lokal starten

```sh
python3 -m http.server 8000
```

Dann <http://localhost:8000> öffnen. Tests der Rechenlogik: `node js/geo.test.js && node js/profile.test.js`

## Aufbau

| Datei | Inhalt |
|---|---|
| `js/config.js` | Dienste, Schlüssel, Startansicht, fest eingebaute Layer |
| `js/geo.js` | Radien, UTMREF/UTM, Koordinaten lesen |
| `js/profile.js` | Gehtempo, Fundstatistik (UK-Studie 2011) |
| `js/services.js` | Wegenetz, Orte, Adresssuche, Wetter |
| `js/files.js` | KML-Export, KML-/GPX-Import |
| `js/main.js` | Karte und Oberfläche |
| `walking-speed-calculator.html` | Gehtempo-Rechner mit Einzelfaktoren |
| `vendor/leaflet/` | Leaflet 1.9.4 |

## Veröffentlichung

GitHub Pages liefert den Stand von `main` direkt aus. In den Einstellungen unter Pages muss „Enforce HTTPS“ eingeschaltet sein, sonst funktionieren Standort und Kopieren nicht.

Betreiberin laut Impressum (`datenschutz.html`) ist die DLRG Ortsgruppe Landau e.V. Ändern sich Vorstand oder Adresse, dort anpassen.

## API-Schlüssel

Der openrouteservice-Schlüssel in `js/config.js` ist für alle Besucher sichtbar; auf einer statischen Seite geht das nicht anders. Um ihn zu verbergen, braucht es einen kleinen Proxy (z. B. Cloudflare Worker), der den Schlüssel ergänzt. Dann `orsUrl` auf den Proxy setzen und `orsKey` leeren.

Einbindung in TYPO3: siehe [USAGE-GUIDE.md](USAGE-GUIDE.md).
