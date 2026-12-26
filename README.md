# Freizeit: Was ist los?

Web-App mit Terminen, Kinos und Ausflugszielen rund um deinen Standort, als Liste und auf der Karte. Läuft unter <https://lennix12.github.io/freizeit/>.

Aufs iPhone: Adresse in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“.

## Woher kommen die Daten?

Es gibt keine eigene Datenbank. Bis auf die Liste für Hannover fragt die App alles beim Öffnen frisch ab, ohne Schlüssel und Konto:

| Was | Quelle | Hinweis |
|---|---|---|
| Termine in Deutschland | [open.destination.one](https://open.destination.one/) | offene Daten der Tourismusregionen, Lizenz steht bei jedem Eintrag |
| Termine in Frankreich und der Westschweiz | [OpenAgenda](https://openagenda.com/) über [Opendatasoft](https://public.opendatasoft.com/explore/dataset/evenements-publics-openagenda/) | Licence Ouverte, höchstens die 1000 nächsten Einträge |
| Termine Pegnitz | [mathematiger/pegnitz](https://github.com/mathematiger/pegnitz) | CC BY-NC 4.0, also keine kommerzielle Nutzung |
| Termine Hannover | `daten/hannover.csv` | Staatstheater Hannover, Theater für Niedersachsen, Schlosstheater Celle, Pavillon, KUFA, Sumpfblume und Herrenhäuser Gärten holt `sammeln.py` jeden Morgen neu. Der Rest ist von Hand gesammelt |
| Termine Berlin | [deutschland-termine.de](https://deutschland-termine.de/) | nur Einträge mit offener Lizenz |
| Spielzeiten in Frankreich | [Data Ciné Indés](https://datacinesindes.fr/) (SCARE) | Licence Ouverte 2.0, unabhängige Kinos ohne die großen Ketten |
| Kinos überall | OpenStreetMap über Nominatim | höchstens 40, mit Link zum Programm des Kinos. Freie Spielzeiten für Deutschland haben wir nicht gefunden |
| Theater überall | OpenStreetMap über Nominatim | höchstens 40, mit Link zum Spielplan des Hauses |
| Ausflugsziele | [OpenStreetMap](https://www.openstreetmap.org/copyright) über Overpass | bis 25 km. Antwortet der Dienst nicht, springen open.destination.one und Nominatim ein |
| Karte, Ortssuche | OpenStreetMap, Nominatim | kostenlos für kleine Nutzung |

Die Abdeckung ist je nach Region verschieden: Wo Gemeinden und Tourismusregionen ihre Termine offen eintragen, ist viel da. Außerhalb von Deutschland, Frankreich und der Westschweiz gibt es bisher kaum Termine, Kinos und Ausflüge funktionieren trotzdem. In manchen deutschen Großstädten, vor allem Hamburg und Berlin, und in Mecklenburg-Vorpommern fehlt vieles.

Die kostenlosen Karten- und Suchdienste sind für private und kleine Projekte gedacht. Bei vielen Besuchern bräuchte die App eigene oder bezahlte Dienste.

## Was macht welche Datei?

| Datei | Aufgabe |
|---|---|
| `index.html`, `style.css` | Grundgerüst und Aussehen |
| `app.js` | Bedienung, Liste und Karte |
| `quellen.js` | holt die Daten und bringt sie in eine gemeinsame Form |
| `quellen.json` | genauere Zusatzquellen für einzelne Gegenden, Schnellwahl der Orte |
| `daten/hannover.csv` | die gesammelten Termine für Hannover und Umgebung |
| `sammeln.py` | holt die Termine der Häuser in und um Hannover |
| `.github/workflows/sammeln.yml` | startet das Sammeln jeden Morgen auf GitHub |
| `leaflet/` | Kartenbibliothek [Leaflet](https://leafletjs.com) (BSD-Lizenz) |
| `sw.js` | merkt sich die letzte Fassung, damit die App ohne Empfang startet |

## Eigene Termine ergänzen

`daten/hannover.csv` auf GitHub öffnen, auf den Stift klicken, eine Zeile ergänzen und speichern:

    2027-03-20,,19:30,Beispielkonzert,Beispielhalle,Hannover,konzert,https://beispiel.de/termin,,,2026-12-26,

Spalten: Datum, letzter Tag (nur bei mehrtägigen Terminen), Uhrzeit, Titel, Ort, Stadt, Kategorie, Link, Breitengrad, Längengrad, zuletzt geprüft, kurze Beschreibung. Ohne Koordinaten steht der Termin auf der Karte in der Ortsmitte. Enthält ein Text ein Komma, kommt er in "Anführungszeichen". Kategorien: `konzert`, `theater`, `tanz`, `oper`, `buehne` (Comedy und Shows), `film`, `ausstellung`, `fuehrung`, `markt`, `sport`, `kurs`, `lesung`, `kirche`, `weitere`.

Für eine weitere Gegend den Block von Hannover in `quellen.json` kopieren: `mitte` ist der Mittelpunkt, `reichweite` die Entfernung bis zum weitesten Ort in Kilometern, `orte` nennt die Koordinaten der Ortsmitten.

## Wie die App rechnet

- Kategorien leitet die App aus Titel und Schlagwörtern ab, das trifft nicht immer.
- „Nur Stadt“ vergleicht den Ortsnamen. Ausflugsziele ohne Ortsangabe zählen bis 7 km dazu.
- Gleiche Termine aus mehreren Quellen werden zusammengelegt, wenn Titel, Tag und Ort passen.
- An die Dienste geht der Standort nur auf etwa einen Kilometer gerundet.

## Tägliche Aktualisierung für Hannover

Unter „Actions“ steht, ob das Sammeln geklappt hat, und „Run workflow“ startet es sofort. Fällt eine Webseite aus oder wird sie umgebaut, bleiben ihre bisherigen Termine stehen und der Lauf zeigt eine Warnung. Vergangene Termine fallen von selbst heraus. Bei Terminen dieser Häuser bleibt ein von Hand geänderter Ort erhalten, der Rest kommt von der Webseite.
