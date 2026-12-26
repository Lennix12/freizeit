#!/usr/bin/env python3
"""Holt die Termine der Häuser in und um Hannover und schreibt sie in daten/hannover.csv.

Läuft täglich über .github/workflows/sammeln.yml. Übernommen werden nur Fakten: Titel, Datum,
Uhrzeit, Ort und Link. Fällt eine Seite aus, bleiben ihre bisherigen Termine stehen.
Termine von Seiten, die hier nicht vorkommen, werden nie überschrieben, nur nach Ablauf entfernt.
"""
import csv
import json
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urlencode, urljoin, urlsplit
from zoneinfo import ZoneInfo

DATEI = Path(__file__).parent / 'daten' / 'hannover.csv'
SPALTEN = ['datum', 'bis', 'uhrzeit', 'titel', 'ort', 'stadt', 'kategorie', 'link', 'lat', 'lon', 'geprueft', 'text']
HEUTE = datetime.now(ZoneInfo('Europe/Berlin')).date()
ENDE = HEUTE + timedelta(days=120)
ORTE = next(q for q in json.loads((Path(__file__).parent / 'quellen.json').read_text('utf-8'))['eigene'] if q['typ'] == 'csv')['orte']
MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
ARTEN = [
    ('ausstellung', r'ausstellung|vernissage'),
    ('lesung', r'lesung|vortrag|vorträge|diskussion|podcast|bilderbuchkino'),
    ('film', r'kino|film'),
    ('buehne', r'comedy|kabarett|show|poetry|slam|varieté|impro'),
    ('tanz', r'ballett|tanzperformance|tanztheater|tanzabend'),
    ('oper', r'\boper\b|operette|musical\b|musiktheater'),
    ('theater', r'theater|bühne|schauspiel'),
    ('konzert', r'konzert|musik|singen|live-act|barock'),
    ('fuehrung', r'(?<!auf)führung|rundgang'),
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


def pavillon(url):
    html = hole(url)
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


def kufa(url):
    html = hole(url)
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


def sumpfblume(url):
    html = hole(url)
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


def herrenhausen(url):
    html = hole(url)
    for kopf in re.findall(r'<a href="[^"]*"[^>]*class="teaser"[^>]*data-start="[^>]*>', html):
        w = {k: unescape(v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', kopf)}
        tage = [date(*map(int, t.split('.')[::-1])) for t in (w['data-start'], w.get('data-end', '')) if re.fullmatch(r'\d\d\.\d\d\.\d{4}', t)]
        if tage:
            yield {'datum': tage[0], 'bis': tage[-1] if tage[-1] > tage[0] else '', 'titel': text(w['data-title']),
                   'link': w['href'], 'ort': 'Ort siehe Link', 'stadt': 'Hannover',      # die Übersicht nennt keinen Saal
                   'kategorie': art(w.get('data-categories', ''), w['data-title'])}


def staatstheater(url):
    """Oper, Ballett und Schauspiel: der Kalender lädt seine Termine seitenweise als JSON, der Reihe nach."""
    lage = {'opern': ('52.37337', '9.7409'), 'marschner': ('52.37337', '9.7409'), 'schauspielhaus': ('52.37346', '9.74392'),
            'cumberland': ('52.37346', '9.74392'), 'ballhof': ('52.37238', '9.73282')}
    for seite in range(1, 41):
        werte = {'current_page': 'kalender', 'current_language': '', 'keyword': '', 'status': '', 'location': 'alle',
                 'category': 'alle', 'date_from': HEUTE, 'q': '', 'p': seite}
        d = json.loads(hole(f'{url}?{urlencode(werte)}'))
        for x in d['EventOverview']:
            monat, jahr = x['DateMonthYear'].split()
            tag = date(int(jahr), MONATE.index(monat.lower()) + 1, int(x['DateDayNum']))
            if tag > ENDE:
                return
            ort, sparte, hinweis = x.get('Location') or '', x.get('ContentCategory') or '', x.get('Status') or ''
            if ort == 'Online' or hinweis == 'Schulvorstellung':
                continue
            lat, lon = next((k for wort, k in lage.items() if ort.lower().startswith(wort)), ('', ''))
            yield {'datum': tag, 'uhrzeit': (x.get('DateTimeStart') or '').strip(), 'titel': text(x['Title']), 'ort': ort or 'Staatstheater',
                   'stadt': x.get('City') or 'Hannover', 'link': x['Slug'], 'lat': lat, 'lon': lon,
                   'kategorie': art(sparte, text(x['Title'])),
                   'text': ' | '.join(filter(None, [sparte, hinweis, text(x.get('OpusInfoShort') or '')]))}
        if d['Pager']['IsLastPage']:
            return
        time.sleep(1)


def tfn(url):
    """Theater für Niedersachsen: Das Formular der Seite liefert je Monat eine Liste, auch mit Gastspielen im Umland."""
    formular = re.search(r'<form method="post" name="filter".*?</form>', hole(url), re.S).group()
    monate = re.findall(r'<option value="(\d+)"', re.search(r'<select[^>]*month.*?</select>', formular, re.S).group())
    werte = {unescape(n): unescape(v) for n, v in re.findall(r'<input type="hidden" name="([^"]*)" value="([^"]*)"', formular)}
    ziel = urljoin(url, unescape(re.search(r'action="([^"]*)"', formular).group(1)))
    for monat in monate:
        if date.fromtimestamp(int(monat)) > ENDE:
            break
        for feldname in re.findall(r'<select[^>]*name="([^"]*)"', formular):
            werte[feldname] = monat if 'month' in feldname else '0'
        time.sleep(1)
        for b in re.split(r'class="eventlist-row ', hole(ziel, werte))[1:]:
            d = re.search(r'(\d\d)\.(\d\d)\.(\d\d)\b', b)
            t = re.search(r'class="production-title">(.*?)</div>(.*?)</div>', b, re.S)
            wo = re.search(r'class="production-infos-location">(.*?)</div>', b, re.S)
            a = re.search(r'href="(/programm/produktion/[^"]*)"', b)
            if not d or not t or not wo:
                continue
            uhr, ort, sparte = ([w.strip() for w in text(wo.group(1)).split('|')] + ['', '', ''])[:3]
            stadt, _, haus = ort.partition(': ')
            if stadt not in ORTE:
                continue
            daheim = stadt == 'Hildesheim'
            # Der Titel ist mitten im Wort kursiv gesetzt und mit einem Haarspatium getrennt
            titel = text(re.sub(r'&hairsp;|&shy;|</?i>|[\u200a\u00ad]', '', t.group(1)))
            zeit = re.search(r'\d\d:\d\d', uhr)
            yield {'datum': date(2000 + int(d.group(3)), int(d.group(2)), int(d.group(1))), 'uhrzeit': zeit.group() if zeit else '',
                   'titel': titel[:1].upper() + titel[1:], 'ort': f'Theater für Niedersachsen, {haus}' if daheim else haus or 'Gastspiel des Theaters für Niedersachsen',
                   'stadt': stadt, 'link': unescape(a.group(1)) if a else url, 'lat': '52.15237' if daheim else '', 'lon': '9.95792' if daheim else '',
                   'kategorie': art(sparte, titel, text(t.group(2))), 'text': ' | '.join(filter(None, [sparte, text(t.group(2))]))}


def celle(url):
    """Schlosstheater Celle: eine Seite je Monat, die Monatslinks stehen auf der ersten."""
    erste = hole(url)
    monate = {int(re.search(r'month%5D=(\d+)', m).group(1)): unescape(m) for m in re.findall(r'href="(/termine\?[^"]*month%5D=\d+[^"]*)"', erste)}
    for beginn, link in sorted(monate.items()):
        monat = datetime.fromtimestamp(beginn, ZoneInfo('Europe/Berlin')).date()
        if monat > ENDE:
            break
        time.sleep(1)
        for tag in hole(urljoin(url, link)).split('class="eventday-date">')[1:]:
            d = re.search(r'(\d\d)\.(\d\d)\.', tag)
            if not d or int(d.group(2)) != monat.month:
                continue
            for b in tag.split('class="eventday-event-single"')[1:]:
                wo, titel, unter = feld(b, 'event-timelocation'), feld(b, 'event-title'), feld(b, 'event-subtitle')
                a = re.search(r'class="event-title">\s*<a href="([^"]*)"', b)
                m = re.match(r'(\d\d:\d\d) Uhr ?(.*)', wo)
                if not titel or not m:
                    continue
                haus, sparte = m.group(2), art(titel, unter)
                im_schloss = haus.startswith('Schloss')
                yield {'datum': date(monat.year, monat.month, int(d.group(1))), 'uhrzeit': m.group(1), 'titel': titel,
                       'ort': haus if im_schloss else f'Schlosstheater Celle, {haus}', 'stadt': 'Celle', 'link': unescape(a.group(1)) if a else url,
                       'lat': '52.62376' if im_schloss else '', 'lon': '10.07795' if im_schloss else '',
                       'kategorie': sparte if sparte != 'weitere' else 'theater',
                       'text': unter}


QUELLEN = {
    'https://staatstheater-hannover.de/de_DE/event.json': staatstheater,
    'https://tfn-online.de/spielplan': tfn,
    'https://schlosstheater-celle.de/termine': celle,
    'https://pavillon-hannover.de/programm': pavillon,
    'https://kufa.info/programm/': kufa,
    'https://sumpfblume.de/veranstaltungen/': sumpfblume,
    'https://herrenhaeuser-gaerten.hannover.de/Veranstaltungen/Veranstaltungskalender': herrenhausen,
}


def hole(url, formular=None):
    daten = urlencode(formular).encode() if formular else None
    anfrage = urllib.request.Request(url, daten, headers={'User-Agent': 'freizeit-termine/1.0 (einmal taeglich)'})
    with urllib.request.urlopen(anfrage, timeout=60) as r:
        return r.read().decode('utf-8', 'replace')


def host(url):
    return urlsplit(url).netloc.removeprefix('www.')


def sammle(url, lies, alte):
    """Termine einer Seite. Von Hand Ergänztes (Ort, Kategorie, Uhrzeit) aus der alten Liste bleibt."""
    bekannt = {(z['datum'], unquote(z['link'])): z for z in alte}
    neu = {}
    for t in lies(url):
        ende = t.get('bis') or t['datum']
        if ende < HEUTE or t['datum'] > ENDE:
            continue
        z = {s: str(t.get(s, '')) for s in SPALTEN}
        z.update(link=urljoin(url, t['link']), geprueft=str(HEUTE))
        alt = bekannt.get((z['datum'], unquote(z['link'])))
        if alt:
            if z['kategorie'] == 'weitere':
                z['kategorie'] = alt['kategorie'] or 'weitere'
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
