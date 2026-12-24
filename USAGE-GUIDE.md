# Einbindung in TYPO3

Inhaltselement vom Typ „HTML“ anlegen und die Karte als iframe einbinden:

```html
<iframe src="https://fynn-lasse.de/dlrg_landau_services/"
        title="Suchradien"
        style="width:100%;height:85vh;border:0"
        allow="geolocation; fullscreen; clipboard-write; web-share"></iframe>
```

So erhält die Einbindung jede Aktualisierung automatisch. Eine früher in TYPO3 kopierte Fassung von `standalone-map.html` bitte ersetzen: Deren Wegenetz-Dienst ist seit November 2026 abgeschaltet.

Eigene Layer fest einbauen: KML oder GPX ins Repository legen und in `js/config.js` unter `permanentLayers` eintragen.
