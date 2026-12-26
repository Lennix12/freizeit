# Freizeit: Was ist los?

Web-App mit Terminen für mehrere Städte. Zurzeit Hannover und Pegnitz, jeweils nur Stadt oder mit Umkreis bis 50 km.

## Online stellen

1. Auf github.com ein neues **öffentliches** Repository anlegen, zum Beispiel `freizeit`.
2. Im leeren Repository auf „uploading an existing file“ klicken und den **Inhalt** dieses Ordners hineinziehen, auch die Ordner `daten` und `icons`. Dann „Commit changes“.
3. Unter **Settings → Pages** bei „Source“ „Deploy from a branch“ wählen, darunter `main` und `/ (root)`, dann „Save“.
4. Nach ein paar Minuten läuft die App unter `https://lennix12.github.io/freizeit/`.
5. Die Adresse auf dem iPhone in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“.

Ein Doppelklick auf `index.html` am Computer reicht nicht, die App braucht eine Webadresse.

## Was macht welche Datei?

| Datei | Aufgabe |
|---|---|
| `index.html` | Grundgerüst der Seite |
| `style.css` | Aussehen |
| `app.js` | lädt Termine, filtert und zeigt sie an |
| `staedte.json` | Liste der Städte: Datenquelle, Farbe, Orte mit Entfernung |
| `daten/hannover.csv` | die Termine für Hannover und Umgebung |
| `sw.js` | merkt sich die letzte Fassung, damit die App ohne Empfang startet |
| `manifest.webmanifest`, `icons/` | Name und Symbol auf dem Handy |

## Termine für Hannover ändern

`daten/hannover.csv` auf GitHub öffnen, auf den Stift klicken, eine Zeile ergänzen und speichern:

    2027-03-20,,19:30,Beispielkonzert,Beispielhalle,Hannover,konzert,https://beispiel.de/termin

Die Spalten sind Datum, letzter Tag (nur bei mehrtägigen Terminen), Uhrzeit, Titel, Ort, Stadt, Kategorie und Link. Enthält ein Text ein Komma, kommt er in "Anführungszeichen". Kategorien: `konzert`, `buehne`, `markt`, `sport`, `kurs`, `lesung`, `kirche`, `weitere`.

Danach in `staedte.json` das Datum bei `stand` anpassen. Kommt ein neuer Ort dazu, dort unter `orte` seine Entfernung eintragen. Orte ohne Eintrag erscheinen nur bei 50 km.

## Weitere Stadt ergänzen

1. In `staedte.json` den Block von Hannover kopieren und `id`, `name`, `farbe`, `stand`, `hinweis`, `links` und `orte` anpassen. Die Stadt selbst bekommt 0 km.
2. Eine Datei wie `daten/hannover.csv` anlegen und bei `quelle` eintragen.

Bietet eine Stadt Kalenderdateien (`.ics`) an, geht auch `"typ": "ics"` wie bei Pegnitz.

## Herkunft der Daten

- **Pegnitz:** wird bei jedem Öffnen direkt aus dem Repository [mathematiger/pegnitz](https://github.com/mathematiger/pegnitz) geladen. Lizenz [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.de): Namensnennung nötig, keine kommerzielle Nutzung. Der Hinweis unten in der App muss deshalb stehen bleiben, und Werbung oder Verkauf sind mit diesen Daten nicht erlaubt.
- **Hannover:** am 26.12.2026 von den Seiten der Veranstalter und örtlichen Kalender zusammengetragen (Pavillon, Herrenhäuser Gärten, KulturFabrik Löseke, Sumpfblume, Celle Tourismus, Steinhude am Meer, StadtHaus Burgdorf). Übernommen sind nur Eckdaten und der Link. Kategorien sind teils von Hand zugeordnet, Entfernungen gerechnet als Luftlinie ab Stadtmitte.
