'use strict';
// Alles, was Daten holt. Jede Quelle liefert Einträge in derselben Form:
// {titel, kategorie, datum, uhrzeit, bis, anzahl, ort, stadt, strasse, lat, lon, ungefaehr, text, preis, link, quelle, lizenz, lizenzUrl}

const berlin = new Intl.DateTimeFormat('sv', {timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short'});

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
  ['kirche', /gottesdienst|andacht|religion|heilige messe/i],
  ['ausstellung', /ausstellung|vernissage|museum/i],
  ['buehne', /theater|bühne|kabarett|comedy|lichtspiel|kino|oper\b|operette|musical|zirkus|circus|varieté|ballett|schauspiel|show/i],
  ['konzert', /konzert|musik|jazz|chor\b/i],
  ['lesung', /lesung|vortrag/i],
  ['fuehrung', /führung|rundgang|rundfahrt|stadtrundgang|exkursion|wanderung/i],
  ['markt', /markt|märkte|börse|messe/i],
  ['kurs', /kurs|workshop|seminar|bildung/i],
  ['sport', /sport|fitness|yoga|lauf\b|turnier/i]
];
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
    const e = {...t, lat: genau ? t.lat : mitte?.[0], lon: genau ? t.lon : mitte?.[1], ungefaehr: !genau, anzahl: 1,
      durchgehend: !!t.bis, link: sichererLink(t.link), quelle: t.quelle || q.herkunft, quelleUrl: q.seite,
      lizenz: t.lizenz || q.lizenz || '', lizenzUrl: q.lizenzUrl || ''};
    const k = [t.titel, t.ort, t.stadt, t.uhrzeit, t.bis].join('|'), alt = gruppen.get(k);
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
  const [bund, ...rest] = await Promise.allSettled([bundesweiteTermine(punkt, km, von, bis), ...nahe.map(q => eigeneTermine(q, von, bis))]);
  const fehlt = [];
  if (bund.status === 'rejected') { console.error(bund.reason); fehlt.push('die bundesweiten Termine'); }
  rest.forEach((r, i) => { if (r.status === 'rejected') { console.error(r.reason); fehlt.push(nahe[i].name); } });
  const alles = ohneDoppelte(rest.flatMap(r => r.value || []), bund.value?.liste || []);
  if (!alles.length && fehlt.length) throw new Error('Keine Quelle erreichbar');
  return {liste: alles, fehlt, abgeschnitten: !!bund.value?.abgeschnitten};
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
async function ladeOrte(punkt, km) {
  const r = Math.min(km, ORTE_MAX_KM);
  try { return {liste: await osmOrte(punkt, r), fehlt: [], begrenzt: km > r}; }
  catch (e) {
    console.error(e);
    return {liste: await tourismusOrte(punkt, r), fehlt: ['OpenStreetMap, deshalb nur eine Auswahl aus Tourismusdaten'], begrenzt: km > r};
  }
}

// ---------- Ortsnamen (Nominatim: nur auf Knopfdruck, höchstens eine Anfrage je Sekunde) ----------
let letzteAnfrage = 0;
async function nominatim(pfad, werte) {
  const warten = letzteAnfrage + 1100 - Date.now();
  letzteAnfrage = Math.max(Date.now(), letzteAnfrage + 1100);
  if (warten > 0) await new Promise(ok => setTimeout(ok, warten));
  const p = new URLSearchParams({format: 'jsonv2', 'accept-language': 'de', addressdetails: 1, ...werte});
  return (await hole(`https://nominatim.openstreetmap.org/${pfad}?${p}`)).json();
}
function alsOrt(x) {
  const a = x.address || {}, name = a.city || a.town || a.village || a.municipality || a.county || x.name || 'Dein Ort';
  return {name, zusatz: [a.county, a.state].filter(z => z && z !== name).join(', '), lat: +x.lat, lon: +x.lon};
}
async function sucheOrt(text) {
  const plz = /^\d{5}$/.test(text);
  const d = await nominatim('search', plz ? {postalcode: text, countrycodes: 'de', limit: 3}
    : {q: text, countrycodes: 'de', limit: 6, layer: 'address'});
  const gesehen = new Set();
  return d.map(alsOrt).filter(o => { const k = o.name + o.zusatz; return !gesehen.has(k) && gesehen.add(k); });
}
async function benenne(punkt) {
  return alsOrt(await nominatim('reverse', {lat: punkt.lat.toFixed(2), lon: punkt.lon.toFixed(2), zoom: 10})).name;
}
