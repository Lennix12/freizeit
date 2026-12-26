'use strict';
// Alles, was Daten holt. Jede Quelle liefert Einträge in derselben Form:
// {titel, kategorie, datum, uhrzeit, bis, anzahl, ort, stadt, strasse, lat, lon, ungefaehr, text, preis, link, quelle, lizenz, lizenzUrl}
// Kinos haben zusätzlich filme: [{titel, fassung, dauer, zeiten: [{uhr, link}]}], wenn Spielzeiten bekannt sind

const berlin = new Intl.DateTimeFormat('sv', {timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short'});

function plusTage(tag, n) {
  const d = new Date(tag + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function entfernungKm(a, b) {
  const r = Math.PI / 180, s = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

async function hole(url, optionen = {}) {
  const r = await fetch(url, {signal: AbortSignal.timeout(30000), ...optionen});
  if (!r.ok) throw new Error(`${new URL(url, location.href).host}: ${r.status}`);
  return r;
}
const sichererLink = u => /^https?:\/\/[^\s]+$/i.test(u || '') ? u : '';

// ---------- Kategorien ----------
const REGELN = [
  ['kirche', /gottesdienst|andacht|religion|heilige messe|\bculte\b|\bprière/i],
  ['ausstellung', /ausstellung|vernissage|museum|\bexpo(s|sitions?)?\b|musée|exhibition|mostra|exposición/i],
  ['film', /lichtspiel|kino|\bfilm|\bcin[ée](ma|-|\b)|projection/i],
  ['tanz', /ballett?\b|ballett|tanztheater|tanzperformance|tanzabend|\bdanse|\bdance\b|schwanensee|nussknacker|casse.noisette|lac des cygnes/i],
  ['oper', /oper\b|operette|\bopera\b|opéra|musicals?\b|musiktheater|comédie musicale/i],
  ['buehne', /kabarett|comedy|zirkus|circus|varieté|\bshow|cirque|humour|stand.?up|one.(wo)?man.show|\bmagie|zauber/i],
  ['theater', /theater|bühne|schauspiel|spectacle|th[ée][âa]tre|comédie|marionnette|puppenspiel|krimidinner/i],
  ['konzert', /konzert|musik|jazz|chor\b|concert|musique|chorale|récital|orchestre|\bmusic/i],
  ['lesung', /lesung|vortrag|conférence|lecture|\bcontes?\b|débat|dédicace/i],
  ['fuehrung', /(?<!auf)führung|rundgang|rundfahrt|stadtrundgang|exkursion|wanderung|visite|balade|\brando|guided tour|\bparcours/i],
  ['markt', /markt|märkte|börse|messe|\bmarchés?\b|brocante|vide.?grenier|braderie/i],
  ['kurs', /kurs|workshop|seminar|bildung|atelier|\bstages?\b|\bcours\b|formation|initiation/i],
  ['sport', /sport|fitness|yoga|lauf\b|turnier|tournoi|\bcourse\b|gymnastique/i]
];
const BUEHNE = new Set(['theater', 'tanz', 'oper', 'buehne', 'konzert']);
function ordneEin(kategorien, titel) {
  // Der Titel zählt zuerst, weil die Kategorien der Tourismusdaten oft mehrdeutig sind
  for (const text of [titel, kategorien.join(' | ')])
    for (const [art, regel] of REGELN) if (regel.test(text)) return art;
  return 'weitere';
}

// ---------- Bundesweit: offene Tourismusdaten ----------
const D1 = 'https://meta.et4.de/rest.ashx/search/?experience=open-data&template=ET2014A.json';
const D1_SEITE = 200, D1_MAX = 1000;
const attribut = (x, k) => (x.attributes || []).find(a => a.key === k)?.value || '';

async function holeD1(typ, punkt, km, zusatz = '') {
  const adresse = o => `${D1}&type=${typ}&latitude=${punkt.lat.toFixed(2)}&longitude=${punkt.lon.toFixed(2)}` +
    `&distance=${Math.round((km + 1) * 1000)}&limit=${D1_SEITE}&offset=${o}${zusatz}`;
  const erste = await (await hole(adresse(0))).json();
  if (erste.status !== 'OK') throw new Error('meta.et4.de: ' + erste.status);
  const gesamt = erste.overallcount || 0, mehr = [];
  for (let o = D1_SEITE; o < Math.min(gesamt, D1_MAX); o += D1_SEITE) mehr.push(hole(adresse(o)).then(r => r.json()));
  const items = [erste, ...await Promise.all(mehr)].flatMap(s => s.items || []);
  return {items, abgeschnitten: gesamt > D1_MAX};
}
function ausD1(x) {
  const text = rel => (x.texts || []).find(t => t.rel === rel && t.type === 'text/plain')?.value?.trim() || '';
  const g = x.geo?.main || {}, urheber = [x.author, x.company].filter(Boolean)[0];
  return {
    titel: (x.title || '').trim(), ort: (x.name || '').trim(), stadt: (x.city || '').replace(/ OT .*/, '').trim(),
    strasse: (x.street || '').trim(), lat: g.latitude, lon: g.longitude,
    text: text('details') || text('teaser'), preis: text('PRICE_INFO'),
    link: sichererLink(x.web) || sichererLink((x.media_objects || []).find(m => /canonical|website|booking/.test(m.rel))?.url),
    quelle: 'open.destination.one' + (urheber ? ', ' + urheber : ''), quelleUrl: 'https://open.destination.one/',
    lizenz: attribut(x, 'license'), lizenzUrl: sichererLink(attribut(x, 'licenseurl'))
  };
}
async function bundesweiteTermine(punkt, km, von, bis) {
  const d = t => t.split('-').reverse().join('.');
  const {items, abgeschnitten} = await holeD1('Event', punkt, km, `&startdate=${d(von)}&enddate=${d(bis)}`);
  return {abgeschnitten, liste: items.map(x => {
    const start = attribut(x, 'interval_first_match_start'), letzter = attribut(x, 'interval_last_match_start');
    if (!start || !x.geo?.main?.latitude) return null;
    const uhr = start.slice(11, 16), t = ausD1(x), ende = attribut(x, 'interval_first_match_end').slice(0, 10);
    // Ein einzelner Zeitraum über mehrere Tage, etwa eine Ausstellung oder ein Kurs
    const tage = ende ? (Date.parse(ende) - Date.parse(start.slice(0, 10))) / 864e5 : 0;
    if (start.slice(0, 10) < von || tage > 1) return {...t, datum: start.slice(0, 10), uhrzeit: '', anzahl: 1, durchgehend: true,
      bis: [ende, letzter.slice(0, 10)].sort().pop(), kategorie: ordneEin(x.categories || [], t.titel)};
    return {...t, datum: start.slice(0, 10), uhrzeit: uhr === '00:00' ? '' : uhr,
      anzahl: +attribut(x, 'interval_match_count') || 1, bis: letzter.slice(0, 10),
      kategorie: ordneEin(x.categories || [], t.titel)};
  }).filter(Boolean)};
}

// ---------- Frankreich, Schweiz und einige mehr: OpenAgenda ----------
const AGENDA = 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/exports/json';
const AGENDA_MAX = 1000;
const KEINE_FREIZEIT = /don (du|de) sang|collecte de sang|recrutement|job.?dating|permanence|france travail|forum de l.emploi/i;
const uhrzeitAus = t => t.slice(11, 16) === '00:00' ? '' : t.slice(11, 16);     // Ortszeit des Termins, ohne Umrechnung
async function agendaTermine(punkt, km, von, bis) {
  const mitte = `geom'POINT(${punkt.lon.toFixed(2)} ${punkt.lat.toFixed(2)})'`;
  const p = new URLSearchParams({limit: AGENDA_MAX, order_by: `distance(location_coordinates, ${mitte})`,
    select: 'title_fr,description_fr,timings,location_name,location_address,location_city,location_coordinates,canonicalurl,keywords_fr,conditions_fr,status',
    where: `within_distance(location_coordinates, ${mitte}, ${Math.round(km + 1)}km) and lastdate_end>=date'${von}' and firstdate_begin<=date'${bis}T23:59:59'`});
  const roh = await (await hole(`${AGENDA}?${p}`)).json();
  return {abgeschnitten: roh.length >= AGENDA_MAX, liste: roh.map(x => {
    const titel = (x.title_fr || '').trim(), worte = [x.keywords_fr].flat().filter(Boolean);
    if (!titel || !x.location_coordinates || KEINE_FREIZEIT.test(`${titel} ${worte.join(' ')}`)
      || /^en ligne/i.test(x.location_name || '')) return null;
    // Nur Tage, an denen im gewählten Zeitraum wirklich etwas ist
    const zeiten = JSON.parse(x.timings || '[]').filter(z => z.begin?.slice(0, 10) <= bis && (z.end || z.begin).slice(0, 10) >= von)
      .sort((a, b) => a.begin.localeCompare(b.begin));
    if (!zeiten.length) return null;
    const erster = zeiten[0], letzter = zeiten[zeiten.length - 1], seitVorher = erster.begin.slice(0, 10) < von;
    return {titel, ort: (x.location_name || '').trim(), stadt: (x.location_city || '').trim(), strasse: (x.location_address || '').split(',')[0].trim(),
      lat: x.location_coordinates.lat, lon: x.location_coordinates.lon, text: (x.description_fr || '').trim(), preis: (x.conditions_fr || '').trim(),
      datum: erster.begin.slice(0, 10), uhrzeit: seitVorher ? '' : uhrzeitAus(erster.begin), anzahl: zeiten.length,
      durchgehend: seitVorher, bis: (seitVorher ? letzter.end || letzter.begin : letzter.begin).slice(0, 10),
      kategorie: ordneEin([...worte, x.location_name || ''], titel), link: sichererLink(x.canonicalurl),
      quelle: 'OpenAgenda', quelleUrl: 'https://openagenda.com/', lizenz: 'Licence Ouverte', lizenzUrl: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/'};
  }).filter(Boolean)};
}

// ---------- Eigene, genauere Quellen (quellen.json) ----------
function liesCsv(text) {
  const zeilen = [];
  let zeile = [], feld = '', innen = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (innen) {
      if (c === '"' && text[i + 1] === '"') { feld += '"'; i++; }
      else if (c === '"') innen = false;
      else feld += c;
    } else if (c === '"') innen = true;
    else if (c === ',') { zeile.push(feld); feld = ''; }
    else if (c === '\n') { zeile.push(feld); zeilen.push(zeile); zeile = []; feld = ''; }
    else if (c !== '\r') feld += c;
  }
  if (feld || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  const kopf = zeilen.shift() || [];
  return zeilen.filter(z => /^\d{4}-\d\d-\d\d$/.test(z[0]))
    .map(z => Object.fromEntries(kopf.map((k, i) => [k.trim(), (z[i] || '').trim()])))
    .map(z => ({...z, lat: parseFloat(z.lat), lon: parseFloat(z.lon)}));
}
function liesIcs(text, kategorie) {
  const frei = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  return text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).map(block => {
    const f = {};
    for (const zeile of block.split(/\r?\n/)) {
      const m = /^([A-Z-]+)(?:;[^:]*)?:(.*)$/.exec(zeile);
      if (m) f[m[1]] = m[2];
    }
    const s = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?/.exec(f.DTSTART || '');
    if (!s) return null;
    let datum = `${s[1]}-${s[2]}-${s[3]}`, uhrzeit = s[4] ? `${s[4]}:${s[5]}` : '';
    if (s[7]) [datum, uhrzeit] = berlin.format(new Date(`${datum}T${uhrzeit}:00Z`)).split(' ');
    const ort = (f.LOCATION || '').split('\\,').map(frei);
    return {datum, bis: '', uhrzeit, titel: frei(f.SUMMARY || ''), stadt: ort.pop() || '', ort: ort.join(', '), kategorie, link: f.URL};
  }).filter(Boolean);
}
async function liesDt(q, von, bis) {
  // Nur Einträge mit offener Lizenz übernehmen
  const d = await (await hole(`https://deutschland-termine.de/api/query?ort=${q.ort}&zeit=${von}..${bis}`)).json();
  return (d.events || []).filter(e => /^(cc|dl-de)/i.test(e.license || '') && e.lat && e.event_status === 'scheduled').map(e => {
    const start = e.start_local || '', lang = e.event_type === 'spanne';
    return {titel: e.title, datum: start.slice(0, 10), uhrzeit: e.all_day || lang ? '' : start.slice(11, 16),
      bis: lang ? (e.end_local || '').slice(0, 10) : '', ort: e.location_name || '', stadt: e.bundesland, strasse: e.street || '',
      lat: e.lat, lon: e.lon, text: e.summary || '', preis: e.price_text || '', link: e.event_url || e.url,
      kategorie: ordneEin(e.category_tags || [], e.title), quelle: 'deutschland-termine.de' + (e.publisher_name ? ', ' + e.publisher_name : ''),
      lizenz: e.license};
  });
}
const rohdaten = new Map();       // eigene Dateien nur einmal je Sitzung laden
async function rohe(q, von, bis) {
  if (q.typ === 'dt') return liesDt(q, von, bis);
  if (!rohdaten.has(q.name)) {
    const laden = q.typ === 'csv' ? hole(q.url).then(r => r.text()).then(liesCsv) : (async () => {
      let fehler;
      for (const basis of q.basis) {
        try {
          return (await Promise.all(q.dateien.map(async d => liesIcs(await (await hole(`${basis}${d}.ics`)).text(), d)))).flat();
        } catch (e) { fehler = e; }
      }
      throw fehler;
    })();
    laden.catch(() => rohdaten.delete(q.name));
    rohdaten.set(q.name, laden);
  }
  return rohdaten.get(q.name);
}
async function eigeneTermine(q, von, bis) {
  const gruppen = new Map();      // gleicher Termin an mehreren Tagen steht nur einmal da
  for (const t of await rohe(q, von, bis)) {
    if (t.datum > bis || (t.bis || t.datum) < von) continue;
    const mitte = q.orte[t.stadt], genau = Number.isFinite(t.lat) && Number.isFinite(t.lon);
    // Pegnitz kennt nur „Bühne“, der Titel verrät oft mehr
    const kategorie = q.typ === 'ics' && t.kategorie === 'buehne' ? ordneEin(['theater'], t.titel) : t.kategorie;
    const e = {...t, kategorie, lat: genau ? t.lat : mitte?.[0], lon: genau ? t.lon : mitte?.[1], ungefaehr: !genau, anzahl: 1,
      durchgehend: !!t.bis, link: sichererLink(t.link), quelle: t.quelle || q.herkunft, quelleUrl: q.seite,
      ...(t.geprueft && sichererLink(t.link) && {quelleUrl: t.link,
        quelle: `${new URL(t.link).host.replace('www.', '')}, zuletzt geprüft am ${t.geprueft.split('-').reverse().join('.')}`}),
      lizenz: t.lizenz || q.lizenz || '', lizenzUrl: q.lizenzUrl || ''};
    // Vorstellungen sollen an jedem ihrer Tage stehen, Wiederkehrendes sonst nur einmal
    const k = [t.titel, t.ort, t.stadt, t.uhrzeit, t.bis, BUEHNE.has(kategorie) ? t.datum : ''].join('|'), alt = gruppen.get(k);
    if (!alt) gruppen.set(k, e);
    else {
      const tage = [alt.datum, alt.bis || alt.datum, t.datum].sort();
      if (t.datum < alt.datum) Object.assign(alt, {link: e.link});
      Object.assign(alt, {datum: tage[0], bis: tage[2], anzahl: alt.anzahl + 1});
    }
  }
  return [...gruppen.values()];
}

// ---------- Doppelte aus verschiedenen Quellen ----------
const wortmenge = s => new Set(s.toLowerCase().replace(/ß/g, 'ss').match(/[\p{L}\d]{3,}/gu) || []);
function aehnlich(a, b) {
  const x = wortmenge(a), y = wortmenge(b), klein = Math.min(x.size, y.size);
  return klein > 0 && [...x].filter(w => y.has(w)).length / klein >= 0.6;
}
function ohneDoppelte(eigene, fremde) {
  const nah = (a, b) => a.lat === undefined || entfernungKm(a, b) < (a.ungefaehr ? 8 : 1);
  const weg = new Set();
  const rest = eigene.filter(a => {
    for (const b of fremde) {
      if (!nah(a, b) || !aehnlich(a.titel, b.titel)) continue;
      if ((b.anzahl > 1 || b.durchgehend) && a.datum >= b.datum && a.datum <= b.bis) return false;       // Reihe: bundesweiter Eintrag bleibt
      if (a.datum === b.datum && (!a.uhrzeit || !b.uhrzeit || a.uhrzeit === b.uhrzeit)) weg.add(b);
    }
    return true;
  });
  return [...rest, ...fremde.filter(b => !weg.has(b))];
}

async function ladeTermine(eigene, punkt, km, von, bis) {
  const nahe = eigene.filter(q => entfernungKm(punkt, {lat: q.mitte[0], lon: q.mitte[1]}) < km + q.reichweite);
  // Die beiden großen Quellen werden überall gefragt, damit es auch an Landesgrenzen passt
  const antworten = await Promise.allSettled([bundesweiteTermine(punkt, km, von, bis), agendaTermine(punkt, km, von, bis),
    ...nahe.map(q => eigeneTermine(q, von, bis))]);
  const namen = ['die Termine der Tourismusregionen', 'OpenAgenda (Frankreich und Schweiz)', ...nahe.map(q => q.name)], fehlt = [];
  antworten.forEach((r, i) => { if (r.status === 'rejected') { console.error(r.reason); fehlt.push(namen[i]); } });
  const [bund, agenda, ...rest] = antworten;
  const alles = ohneDoppelte(rest.flatMap(r => r.value || []), [...bund.value?.liste || [], ...agenda.value?.liste || []]);
  if (!alles.length && fehlt.length) throw new Error('Keine Quelle erreichbar');
  return {liste: alles, fehlt, abgeschnitten: !!(bund.value?.abgeschnitten || agenda.value?.abgeschnitten)};
}

// ---------- Kino ----------
const KINO_FR = 'https://datacinesindes.fr/data-fair/api/v1/datasets/programmation-cinemas/lines';
const KINO_SEITE = 1000, KINO_SEITEN = 4;
const klartext = s => new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent.trim();   // &rsquo; und Ähnliches
const FASSUNG = {VF: 'französisch', VERSION_LOCAL: 'französisch', VO: 'Originalfassung', VOST: 'Original mit Untertiteln',
  VERSION_ORIGINAL: 'Originalfassung', VERSION_ORIGINAL_LOCAL: 'französisch'};
async function franzoesischeKinos(punkt, km, tag) {
  const p = new URLSearchParams({size: KINO_SEITE, sort: 'showstart,filmtitle', showstart_gte: tag, showstart_lt: plusTage(tag, 1),
    geo_distance: `${punkt.lon.toFixed(2)},${punkt.lat.toFixed(2)},${Math.round(km + 1)}km`,
    select: 'filmtitle,showstart,cinenom,cineid,cineadresse,cineville,filmversion,showurl,duree,_geopoint'});
  const seite = n => hole(`${KINO_FR}?${p}&page=${n}`).then(r => r.json());
  const erste = await seite(1), seiten = Math.min(KINO_SEITEN, Math.ceil(erste.total / KINO_SEITE));
  const alle = [erste, ...await Promise.all(Array.from({length: Math.max(0, seiten - 1)}, (_, i) => seite(i + 2)))].flatMap(d => d.results);
  const kinos = new Map();
  for (const v of alle) {
    if (!v._geopoint || !v.showstart || Date.parse(v.showstart) < Date.now() - 15 * 6e4) continue;    // läuft schon
    if (!kinos.has(v.cineid)) {
      const [lat, lon] = v._geopoint.split(',').map(Number);
      kinos.set(v.cineid, {titel: klartext(v.cinenom), kategorie: 'programm', ort: '', stadt: klartext(v.cineville), strasse: klartext(v.cineadresse),
        lat, lon, link: '', filme: new Map(), quelle: 'SCARE, Data Ciné Indés', quelleUrl: 'https://datacinesindes.fr/',
        lizenz: 'Licence Ouverte 2.0', lizenzUrl: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/'});
    }
    const filme = kinos.get(v.cineid).filme, titel = klartext(v.filmtitle), fassung = FASSUNG[v.filmversion] || '', k = titel + fassung;
    if (!filme.has(k)) filme.set(k, {titel, fassung, dauer: +v.duree || 0, zeiten: []});
    filme.get(k).zeiten.push({uhr: v.showstart.slice(11, 16), link: sichererLink(v.showurl)});
  }
  return [...kinos.values()].map(k => ({...k, filme: [...k.filme.values()]}));
}
const kinosHier = new Map();        // die Kinos eines Ortes nur einmal je Sitzung suchen
// Theater überall, mit Link zum Spielplan. Für viele Häuser gibt es keine offenen Termindaten
const haeuserHier = new Map();
function theaterInDerNaehe(punkt, km) {
  const k = [punkt.lat.toFixed(2), punkt.lon.toFixed(2), km].join();
  if (!haeuserHier.has(k)) {
    const laden = nominatimOrte('theatre', 'theater', punkt, km);
    laden.catch(() => haeuserHier.delete(k));
    haeuserHier.set(k, laden);
  }
  return haeuserHier.get(k);
}
function kinosInDerNaehe(punkt, km) {
  const k = [punkt.lat.toFixed(2), punkt.lon.toFixed(2), km].join();
  if (!kinosHier.has(k)) {
    const laden = nominatimOrte('cinema', 'kino', punkt, km);
    laden.catch(() => kinosHier.delete(k));
    kinosHier.set(k, laden);
  }
  return kinosHier.get(k);
}
async function ladeKino(punkt, km, tag) {
  const [fr, osm] = await Promise.allSettled([franzoesischeKinos(punkt, km, tag), kinosInDerNaehe(punkt, km)]);
  if (fr.status === 'rejected' && osm.status === 'rejected') throw fr.reason;
  const fehlt = [];
  if (fr.status === 'rejected') { console.error(fr.reason); fehlt.push('die französischen Spielzeiten'); }
  if (osm.status === 'rejected') { console.error(osm.reason); fehlt.push('das Kinoverzeichnis'); }
  const mit = fr.value || [], ohne = (osm.value || []).filter(o => {
    const gleich = mit.find(m => { const d = entfernungKm(m, o); return d < .06 || d < .4 && aehnlich(m.titel, o.titel); });
    if (gleich) gleich.link ||= o.link;
    return !gleich;
  });
  return {liste: [...mit, ...ohne.map(o => ({...o}))], fehlt};
}

// ---------- Ausflugsziele ----------
const ORTSARTEN = [
  ['museum', '["tourism"~"^(museum|gallery)$"]'], ['tiere', '["tourism"~"^(zoo|aquarium)$"]'],
  ['spass', '["tourism"="theme_park"]'], ['spass', '["leisure"~"^(water_park|miniature_golf|escape_game|ice_rink|trampoline_park)$"]'],
  ['kultur', '["amenity"~"^(theatre|cinema|arts_centre|planetarium)$"]'], ['burg', '["historic"~"^(castle|monastery|ruins)$"]'],
  ['natur', '["tourism"="viewpoint"]'], ['natur', '["leisure"="nature_reserve"]'], ['natur', '["natural"="cave_entrance"]'],
  ['park', '["leisure"="garden"]["garden:type"!="private"]'], ['bad', '["leisure"="swimming_area"]'], ['bad', '["amenity"="public_bath"]']
];
const ORTE_MAX_KM = 25;
function osmArt(t) {
  if (/museum|gallery/.test(t.tourism)) return 'museum';
  if (/zoo|aquarium/.test(t.tourism)) return 'tiere';
  if (t.leisure === 'swimming_area' || t.amenity === 'public_bath') return 'bad';
  if (t.tourism === 'theme_park' || /water_park|miniature_golf|escape_game|ice_rink|trampoline_park/.test(t.leisure)) return 'spass';
  if (/theatre|cinema|arts_centre|planetarium/.test(t.amenity)) return 'kultur';
  if (/castle|monastery|ruins/.test(t.historic)) return 'burg';
  return t.leisure === 'garden' ? 'park' : 'natur';
}
async function osmOrte(punkt, km) {
  const um = `(around:${Math.round(km * 1000)},${punkt.lat.toFixed(2)},${punkt.lon.toFixed(2)})`;
  const abfrage = `[out:json][timeout:25];(${ORTSARTEN.map(([, f]) => `nwr${f}["name"]${um};`).join('')});out center tags 1500;`;
  const d = await (await hole('https://overpass-api.de/api/interpreter', {method: 'POST', body: new URLSearchParams({data: abfrage})})).json();
  if (d.remark && !d.elements?.length) throw new Error(d.remark);
  const gesehen = new Set();
  return d.elements.map(e => {
    const t = e.tags || {}, p = e.center || e;
    return {titel: t.name, kategorie: osmArt(t), ort: '', stadt: t['addr:city'] || '',
      strasse: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), lat: p.lat, lon: p.lon,
      zeiten: t.opening_hours || '', text: t.description || '', link: sichererLink(t.website || t['contact:website']),
      quelle: 'OpenStreetMap-Mitwirkende', quelleUrl: 'https://www.openstreetmap.org/copyright', lizenz: 'ODbL', lizenzUrl: 'https://opendatacommons.org/licenses/odbl/'};
  }).filter(o => {
    const k = `${o.titel}|${o.lat?.toFixed(2)}|${o.lon?.toFixed(2)}`;
    return o.lat && !gesehen.has(k) && gesehen.add(k);
  });
}
// Ersatz, wenn OpenStreetMap nicht antwortet: Ziele aus den Tourismusdaten, ohne Läden, Ämter und Toiletten
const ZIELE = [['museum', /muse|galerie/i], ['tiere', /tiergehege|tierpark|zoo\b/i], ['bad', /bad\b|bäder|baden|therme|badesee/i],
  ['burg', /burg|schloss|kloster|ruine/i], ['park', /park\b|garten|gärten/i],
  ['natur', /natur|höhle|aussicht|felsen|see\b/i], ['spass', /freizeitpark|erlebnis|kletter|minigolf|escape|unterhaltung/i],
  ['kultur', /theater|kino|oper|kultur|sehenswürdig|sehenswert|denkmal|historisch/i]];
async function tourismusOrte(punkt, km) {
  const {items} = await holeD1('POI', punkt, km);
  const gesehen = new Set();
  return items.filter(x => x.geo?.main?.latitude).map(x => {
    const o = ausD1(x), kat = (x.categories || []).join(' | ');
    if (/toilet|parkplatz|einkauf|dienstleist|verein|geschäfte|apotheke|einzelhandel|tourist.?info|defibrillator|ladestation/i.test(kat + ' ' + o.titel)) return null;
    const art = [o.titel, kat].map(s => ZIELE.find(([, r]) => r.test(s))?.[0]).find(Boolean);
    return art && {...o, ort: '', kategorie: art};
  }).filter(o => o && !gesehen.has(o.titel) && gesehen.add(o.titel));
}
// Außerhalb Deutschlands kennen die Tourismusdaten nichts, dann hilft das Ortsverzeichnis mit einigen Arten weiter
async function verzeichnisOrte(punkt, km) {
  const listen = [];
  for (const [begriff, art] of [['museum', 'museum'], ['castle', 'burg'], ['theatre', 'kultur'], ['zoo', 'tiere'], ['viewpoint', 'natur']])
    listen.push(...await nominatimOrte(begriff, art, punkt, km));
  return listen;
}
async function ersatzOrte(punkt, km) {
  const orte = await tourismusOrte(punkt, km).catch(() => []);
  if (orte.length >= 40) return orte;
  const mehr = await verzeichnisOrte(punkt, km).catch(e => { if (!orte.length) throw e; return []; });
  return [...orte, ...mehr.filter(m => !orte.some(o => entfernungKm(o, m) < .3 && aehnlich(o.titel, m.titel)))];
}
async function ladeOrte(punkt, km) {
  const r = Math.min(km, ORTE_MAX_KM);
  try { return {liste: await osmOrte(punkt, r), fehlt: [], begrenzt: km > r}; }
  catch (e) {
    console.error(e);
    return {liste: await ersatzOrte(punkt, r), fehlt: ['die große Ortssuche, deshalb nur eine Auswahl'], begrenzt: km > r};
  }
}

// ---------- Ortsnamen (Nominatim: nur auf Knopfdruck, höchstens eine Anfrage je Sekunde) ----------
let letzteAnfrage = 0;
async function nominatim(pfad, werte, nochmal = true) {
  const warten = letzteAnfrage + 1100 - Date.now();
  letzteAnfrage = Math.max(Date.now(), letzteAnfrage + 1100);
  if (warten > 0) await new Promise(ok => setTimeout(ok, warten));
  const p = new URLSearchParams({format: 'jsonv2', 'accept-language': 'de', addressdetails: 1, ...werte});
  try { return await (await hole(`https://nominatim.openstreetmap.org/${pfad}?${p}`)).json(); }
  catch (e) {                       // bei Andrang lehnt der Dienst einzelne Anfragen ab
    if (!nochmal || !navigator.onLine) throw e;
    letzteAnfrage = Math.max(letzteAnfrage, Date.now() + 1500);
    return nominatim(pfad, werte, false);
  }
}
function alsOrt(x) {
  const a = x.address || {}, name = a.city || a.town || a.village || a.municipality || a.county || x.name || 'Dein Ort';
  const land = a.country_code || '';
  // Datenquellen im Ausland nennen den Ort in der Landessprache, etwa Strasbourg statt Straßburg
  return {name, lokal: x.namedetails?.name || '', land, lat: +x.lat, lon: +x.lon,
    zusatz: [a.county, a.state, land === 'de' ? '' : a.country].filter(z => z && z !== name).join(', ')};
}
async function sucheOrt(text, hier) {
  const plz = /^\d{4,5}$/.test(text);
  let d = await nominatim('search', plz ? {postalcode: text, limit: 20} : {q: text, limit: 8, layer: 'address', namedetails: 1});
  d = d.map(alsOrt);
  if (plz) {                        // Postleitzahlen gibt es mehrfach auf der Welt: erst das aktuelle Land, dann die Nachbarn
    const nah = [hier, 'de', 'fr', 'at', 'ch', 'be', 'lu', 'it', 'es', 'dk', 'pl', 'cz', 'nl'];
    d = d.filter(o => nah.includes(o.land)).sort((a, b) => nah.indexOf(a.land) - nah.indexOf(b.land));
  }
  const gesehen = new Set();
  return d.filter(o => { const k = o.name + o.zusatz; return !gesehen.has(k) && gesehen.add(k); });
}
const benenne = async punkt => {
  const {name, lokal, land} = alsOrt(await nominatim('reverse', {lat: punkt.lat.toFixed(2), lon: punkt.lon.toFixed(2), zoom: 10, namedetails: 1}));
  return {name, lokal, land};
};
// Alle Orte einer Art im Umkreis, höchstens 40
async function nominatimOrte(begriff, art, punkt, km) {
  const lat = +punkt.lat.toFixed(2), lon = +punkt.lon.toFixed(2), h = km / 111.2, b = h / Math.cos(lat * Math.PI / 180);
  const d = await nominatim('search', {q: `[${begriff}]`, viewbox: [lon - b, lat + h, lon + b, lat - h].map(x => x.toFixed(3)).join(),
    bounded: 1, limit: 40, extratags: 1, namedetails: 1});
  return d.filter(x => x.name && !/^(abandoned|disused|demolished)/.test(x.category || '')).map(x => {
    const a = x.address || {}, t = x.extratags || {};
    return {titel: x.namedetails?.name || x.name, kategorie: art, ort: '', stadt: a.city || a.town || a.village || a.municipality || '',
      strasse: [a.road, a.house_number].filter(Boolean).join(' '), lat: +x.lat, lon: +x.lon, zeiten: t.opening_hours || '', text: '',
      link: sichererLink(t.website || t['contact:website']), quelle: 'OpenStreetMap-Mitwirkende', quelleUrl: 'https://www.openstreetmap.org/copyright',
      lizenz: 'ODbL', lizenzUrl: 'https://opendatacommons.org/licenses/odbl/'};
  });
}
