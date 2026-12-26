#!/usr/bin/env python3
"""Holt die Termine der Hannoverschen Häuser und schreibt sie in daten/hannover.csv.

Läuft täglich über .github/workflows/sammeln.yml. Übernommen werden nur Fakten: Titel, Datum,
Uhrzeit, Ort und Link. Fällt eine Seite aus, bleiben ihre bisherigen Termine stehen.
Termine von Seiten, die hier nicht vorkommen, werden nie überschrieben, nur nach Ablauf entfernt.
"""
import csv
import re
import sys
import urllib.request
from datetime import date, datetime, timedelta
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from zoneinfo import ZoneInfo

DATEI = Path(__file__).parent / 'daten' / 'hannover.csv'
SPALTEN = ['datum', 'bis', 'uhrzeit', 'titel', 'ort', 'stadt', 'kategorie', 'link', 'lat', 'lon', 'geprueft']
HEUTE = datetime.now(ZoneInfo('Europe/Berlin')).date()
ENDE = HEUTE + timedelta(days=120)
MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
ARTEN = [
    ('ausstellung', r'ausstellung|vernissage'),
    ('lesung', r'lesung|vortrag|vorträge|diskussion|podcast|bilderbuchkino'),
    ('buehne', r'comedy|kabarett|theater|bühne|show|tanzperformance|poetry|slam|varieté|kino|film'),
    ('konzert', r'konzert|musik|singen|live-act|barock'),
    ('fuehrung', r'führung|rundgang'),
    ('markt', r'markt|börse|basar|messe'),
    ('kurs', r'workshop|kurs|seminar'),
]


def text(html):
    return re.sub(r'\s+', ' ', unescape(re.sub(r'<[^>]*>', ' ', html))).strip()


def feld(block, klasse):
    """Text des ersten Elements mit genau dieser Klasse."""
    m = re.search(r'class="%s"[^>]*>(.*?)</(?:div|h\d)>' % klasse, block, re.S)
    return text(m.group(1)) if m else ''


def art(*texte):
    for t in texte:
        for name, regel in ARTEN:
            if re.search(regel, t, re.I):
                return name
    return 'weitere'


def ohne_jahr(tag, monat):
    """Tag ohne Jahresangabe: der nächste, der nicht schon länger vorbei ist."""
    d = date(HEUTE.year, monat, tag)
    return d if d >= HEUTE - timedelta(days=30) else date(HEUTE.year + 1, monat, tag)


def pavillon(html):
    for b in html.split('event-teaser-row">')[1:]:
        typ, wann = feld(b, 'event-type'), feld(b, 'event-datetime')
        d = re.search(r'(\d\d)\.(\d\d)\.(\d{4})', wann)
        a = re.search(r'class="event-title">\s*<a href="([^"]+)">(.*?)</a>', b, re.S)
        if not d or not a or typ == 'Beratung':
            continue
        uhr, titel = re.search(r'\d\d:\d\d', wann), text(a.group(2))
        aegi = re.search(r'[\s•–-]*im Theater am Aegi$', titel)
        yield {'datum': date(*map(int, d.groups()[::-1])), 'uhrzeit': uhr.group() if uhr else '',
               'titel': titel[:aegi.start()] if aegi else titel, 'link': a.group(1), 'stadt': 'Hannover',
               'kategorie': art(typ, titel), 'ort': 'Theater am Aegi' if aegi else 'Kulturzentrum Pavillon',
               'lat': '52.36763' if aegi else '52.38031', 'lon': '9.74316' if aegi else '9.74527'}


def kufa(html):
    for b in html.split('event-teaser-row">')[1:]:
        wann = re.search(r'class="event-datetime">(.*?)</span>', b, re.S)
        typ = re.search(r'class="event-type">(.*?)</span>', b, re.S)
        a = re.search(r'class="event-title">\s*<a href="([^"]+)">(.*?)</a>', b, re.S)
        d = wann and re.search(r'(\d\d)\.(\d\d)\.(\d{4})?', text(wann.group(1)))
        if not d or not a:
            continue
        tag, monat, jahr = d.groups()
        uhr, titel = re.search(r'\d\d:\d\d', wann.group(1)), text(a.group(2))
        if uhr and uhr.group() < '06:00':       # gemeint ist die Nacht danach, die Uhrzeit wäre irreführend
            uhr = None
        yield {'datum': date(int(jahr), int(monat), int(tag)) if jahr else ohne_jahr(int(tag), int(monat)),
               'uhrzeit': uhr.group() if uhr else '', 'titel': titel, 'link': a.group(1),
               'ort': 'KulturFabrik Löseke', 'stadt': 'Hildesheim', 'lat': '52.16163', 'lon': '9.95829',
               'kategorie': art(text(typ.group(1)) if typ else '', titel)}


def sumpfblume(html):
    for b in html.split(' type-veranstaltung ')[1:]:
        a = re.search(r'href="(https://sumpfblume\.de/aktuelles/veranstaltung/[^"]+)"', b)
        d = re.search(r'(\d{1,2})\. (%s) (\d{4})' % '|'.join(MONATE), b, re.I)
        t = re.search(r'<h3[^>]*>(.*?)</h3>', b, re.S)
        if not a or not d or not t:
            continue
        titel = text(t.group(1))
        yield {'datum': date(int(d.group(3)), MONATE.index(d.group(2).lower()) + 1, int(d.group(1))), 'titel': titel,
               'link': a.group(1), 'ort': 'Kulturzentrum Sumpfblume', 'stadt': 'Hameln', 'lat': '52.09832', 'lon': '9.35543',
               'kategorie': art(' '.join(re.findall(r'category-([\w-]+)', b.split('"', 1)[0])), titel)}


def herrenhausen(html):
    for kopf in re.findall(r'<a href="[^"]*"[^>]*class="teaser"[^>]*data-start="[^>]*>', html):
        w = {k: unescape(v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', kopf)}
        tage = [date(*map(int, t.split('.')[::-1])) for t in (w['data-start'], w.get('data-end', '')) if re.fullmatch(r'\d\d\.\d\d\.\d{4}', t)]
        if tage:
            yield {'datum': tage[0], 'bis': tage[-1] if tage[-1] > tage[0] else '', 'titel': text(w['data-title']),
                   'link': w['href'], 'ort': 'Ort siehe Link', 'stadt': 'Hannover',      # die Übersicht nennt keinen Saal
                   'kategorie': art(w.get('data-categories', ''), w['data-title'])}


QUELLEN = {
    'https://pavillon-hannover.de/programm': pavillon,
    'https://kufa.info/programm/': kufa,
    'https://sumpfblume.de/veranstaltungen/': sumpfblume,
    'https://herrenhaeuser-gaerten.hannover.de/Veranstaltungen/Veranstaltungskalender': herrenhausen,
}


def hole(url):
    anfrage = urllib.request.Request(url, headers={'User-Agent': 'freizeit-termine/1.0 (einmal taeglich)'})
    with urllib.request.urlopen(anfrage, timeout=60) as r:
        return r.read().decode('utf-8', 'replace')


def host(url):
    return urlsplit(url).netloc.removeprefix('www.')


def sammle(url, lies, alte):
    """Termine einer Seite. Von Hand Ergänztes (Ort, Kategorie, Uhrzeit) aus der alten Liste bleibt."""
    bekannt = {(z['datum'], unquote(z['link'])): z for z in alte}
    neu = {}
    for t in lies(hole(url)):
        ende = t.get('bis') or t['datum']
        if ende < HEUTE or t['datum'] > ENDE:
            continue
        z = {s: str(t.get(s, '')) for s in SPALTEN}
        z.update(link=urljoin(url, t['link']), geprueft=str(HEUTE))
        alt = bekannt.get((z['datum'], unquote(z['link'])))
        if alt:
            z['kategorie'] = alt['kategorie'] or z['kategorie']
            z['uhrzeit'] = z['uhrzeit'] or alt['uhrzeit']
            z['ort'] = alt['ort'] or z['ort']
            if alt['lat']:
                z.update(lat=alt['lat'], lon=alt['lon'])
            if alt['titel'].casefold() == z['titel'].casefold():      # Seite schreibt alles groß
                z['titel'] = alt['titel']
        neu[z['datum'], z['uhrzeit'], z['link']] = z
    return list(neu.values())


def main():
    with DATEI.open(encoding='utf-8-sig', newline='') as f:
        alle = [{s: z.get(s) or '' for s in SPALTEN} for z in csv.DictReader(f)]
    alle = [z for z in alle if (z['bis'] or z['datum']) >= str(HEUTE)]
    ausfall = 0
    for url, lies in QUELLEN.items():
        alte = [z for z in alle if host(z['link']) == host(url)]
        try:
            neu = sammle(url, lies, alte)
            # Plötzlich fast leer heißt meist: Die Seite wurde umgebaut
            if len(neu) < max(1, len(alte) // 4):
                raise ValueError(f'nur {len(neu)} Termine gefunden, bisher {len(alte)}')
        except Exception as e:
            ausfall += 1
            print(f'::warning::{host(url)}: {e}. Die bisherigen Termine bleiben stehen.')
            continue
        print(f'{host(url)}: {len(neu)} Termine, bisher {len(alte)}')
        alle = [z for z in alle if host(z['link']) != host(url)] + neu
    alle.sort(key=lambda z: (z['datum'], z['uhrzeit'], z['titel'], z['link']))
    with DATEI.open('w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, SPALTEN, lineterminator='\n')
        w.writeheader()
        w.writerows(alle)
    return 1 if ausfall == len(QUELLEN) else 0


if __name__ == '__main__':
    sys.exit(main())
