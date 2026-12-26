'use strict';
const $ = id => document.getElementById(id);
const TERMINARTEN = {alle: 'Alles', konzert: 'Konzerte', theater: 'Theater', tanz: 'Ballett und Tanz', oper: 'Oper und Musical',
  buehne: 'Comedy und Shows', film: 'Filme', ausstellung: 'Ausstellungen', fuehrung: 'Führungen',
  markt: 'Märkte', lesung: 'Lesungen und Vorträge', kurs: 'Kurse', sport: 'Sport', kirche: 'Kirche', weitere: 'Feste und mehr'};
const ORTARTEN = {alle: 'Alles', museum: 'Museen', kultur: 'Theater und Kultur', burg: 'Burgen und Klöster', natur: 'Natur und Aussicht',
  park: 'Gärten und Parks', bad: 'Baden', tiere: 'Zoos und Tiere', spass: 'Freizeitspaß'};
const ZEITEN = {heute: 'Heute', wochenende: 'Wochenende', woche: '7 Tage', monat: '30 Tage', quartal: '3 Monate'};
const KINOARTEN = {alle: 'Alle', programm: 'Mit Spielzeiten', kino: 'Ohne Spielzeiten'};
const ARTEN = {termine: TERMINARTEN, kino: KINOARTEN, orte: ORTARTEN};
const EINHEIT = {termine: ['Termin', 'Termine'], kino: ['Kino', 'Kinos'], orte: ['Ausflugsziel', 'Ausflugsziele']};
const WAS = {termine: 'Termine', kino: 'Kino', orte: 'Ausflüge'}, WIE = {liste: 'Liste', karte: 'Karte'};
const tagText = new Intl.DateTimeFormat('de', {timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long'});
const wochentag = new Intl.DateTimeFormat('de', {timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'numeric'});
const hierUndJetzt = new Intl.DateTimeFormat('sv', {dateStyle: 'short'});            // Zeitzone des Geräts, auch auf Reisen
const kurz = new Intl.DateTimeFormat('de', {timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric'});

const speicher = {
  lies(k, sonst) { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } },
  setze(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privates Surfen */ } }
};
let konfig = {schnellwahl: [], eigene: []};
let ort = null;                                   // {name, lat, lon, gps}
let gebiet = speicher.lies('gebiet', {nurStadt: false, km: 25});
let was = 'termine', wie = 'liste', zeit = 'woche', kinotag = 0, art = 'alle';
let haeuser = [];                                  // Theater in der Nähe, stehen unter den Terminen
let daten = {liste: [], fehlt: []}, ladung = 0, karte = null, ebene = null;
const zwischen = new Map();                       // Ergebnisse dieser Sitzung

const heute = () => hierUndJetzt.format(new Date());
const alsDatum = tag => new Date(tag + 'T12:00:00Z'), plus = plusTage;
const kinotage = () => Object.fromEntries(Array.from({length: 7}, (_, i) =>
  ['tag' + i, ['Heute', 'Morgen'][i] || wochentag.format(alsDatum(plus(heute(), i)))]));
function zeitraum() {
  const h = heute(), wt = (alsDatum(h).getUTCDay() + 6) % 7;     // Montag = 0
  if (zeit === 'heute') return [h, h];
  if (zeit === 'wochenende') return [wt === 6 ? h : plus(h, Math.max(0, 5 - wt)), plus(h, 6 - wt)];
  return [h, plus(h, {woche: 6, monat: 29, quartal: 89}[zeit])];
}

// ---------- Hilfen für die Anzeige ----------
function el(name, text, klasse) {
  const e = document.createElement(name);
  if (text) e.textContent = text;
  if (klasse) e.className = klasse;
  return e;
}
function verweis(text, url) {
  const a = el('a', text);
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  return a;
}
function knopf(text, tun) {
  const b = el('button', text);
  b.type = 'button';
  b.addEventListener('click', tun);
  return b;
}
function auswahl(id, werte, aktiv, setze, zahl) {
  const box = $(id), arten = JSON.stringify(werte);
  if (box.dataset.arten !== arten) {
    box.dataset.arten = arten;
    box.replaceChildren(...Object.keys(werte).map(w => {
      const b = knopf(werte[w], () => setze(w));
      b.dataset.wert = w;
      return b;
    }));
  }
  for (const b of box.children) {
    const w = b.dataset.wert;
    b.setAttribute('aria-pressed', w === aktiv);
    if (zahl) {
      b.textContent = `${werte[w]} ${zahl[w] || 0}`;
      b.hidden = !zahl[w] && w !== 'alle' && w !== aktiv;
    }
  }
}

// ---------- Filtern ----------
const kmText = t => t.km === undefined ? 'Entfernung unbekannt' : t.km < 1 ? 'unter 1 km' : `${Math.round(t.km)} km`;
function gleicheStadt(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  return a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ') || a.startsWith(b + ',');
}
function imGebiet(t) {
  if (gebiet.nurStadt) return t.stadt ? [ort.name, ort.lokal].some(n => n && gleicheStadt(t.stadt, n)) : t.km <= 7;   // Ziele ohne Ortsangabe: 7 km
  return t.km === undefined ? gebiet.km >= 50 : t.km <= gebiet.km;
}
const laeuft = t => t.durchgehend || t.anzahl > 3;

function zeige() {
  const wort = $('suche').value.trim().toLowerCase(), arten = ARTEN[was];
  const da = daten.liste.filter(t => imGebiet(t) && (!wort || [t.titel, t.ort, t.stadt, ...(t.filme || []).map(f => f.titel)].join(' ').toLowerCase().includes(wort)));
  const zahl = {alle: da.length};
  da.forEach(t => { zahl[t.kategorie] = (zahl[t.kategorie] || 0) + 1; });
  auswahl('was', WAS, was, w => { was = w; art = 'alle'; lade(); });
  auswahl('wie', WIE, wie, w => {
    wie = w;
    zeige();
    if (w === 'karte') document.querySelector('.wahl').scrollIntoView({block: 'start'});
  });
  if (was === 'kino') auswahl('zeit', kinotage(), 'tag' + kinotag, z => { kinotag = +z.slice(3); lade(); });
  else auswahl('zeit', ZEITEN, zeit, z => { zeit = z; lade(); });
  auswahl('art', arten, art, a => { art = a; zeige(); }, zahl);
  $('zeit').hidden = was === 'orte' || was === 'kino' && ort.land !== 'fr' && !daten.laedt && !daten.liste.some(t => t.filme);
  $('art').hidden = was === 'kino' && !(zahl.programm && zahl.kino);
  $('suche').placeholder = was === 'kino' ? 'Kino oder Film suchen' : 'In den Ergebnissen suchen';
  $('nur').textContent = ort ? `Nur ${ort.name}` : 'Nur Stadt';
  $('nur').setAttribute('aria-pressed', gebiet.nurStadt);
  $('umkreis').setAttribute('aria-pressed', !gebiet.nurStadt);
  $('regler').hidden = gebiet.nurStadt;
  $('km').value = gebiet.km;
  $('kmText').textContent = gebiet.km + ' km';

  const treffer = da.filter(t => art === 'alle' || t.kategorie === art);
  $('karte').hidden = wie !== 'karte';
  $('liste').hidden = wie !== 'liste';
  if (wie === 'karte') zeichneKarte(treffer); else zeichneListe(treffer);
  if (daten.laedt) return;
  $('info').textContent = treffer.length ? `${treffer.length} ${EINHEIT[was][treffer.length === 1 ? 0 : 1]}`
    : was === 'kino' ? 'Hier ist kein Kino eingetragen. Ein größerer Umkreis zeigt mehr.' : 'Hier ist nichts eingetragen. Ein größerer Umkreis oder Zeitraum zeigt mehr.';
  const hinweise = [];
  if (daten.fehlt.length) hinweise.push('Gerade nicht erreichbar: ' + daten.fehlt.join(', ') + '.');
  if (daten.abgeschnitten) hinweise.push('Hier gibt es sehr viel, gezeigt werden die 1000 nächstgelegenen Einträge. Ein kleinerer Umkreis zeigt alles.');
  if (daten.begrenzt && !gebiet.nurStadt) hinweise.push(`Ausflugsziele werden bis ${ORTE_MAX_KM} km gesucht.`);
  if (was === 'kino' && !da.some(t => t.filme) && da.length)
    hinweise.push((ort.land === 'fr' ? 'Für die Kinos hier sind an diesem Tag keine freien Spielzeiten eingetragen.' : 'Spielzeiten gibt es frei nur für Frankreich.') + ' Hier kommst du über das Kino direkt zu seinem Programm.');
  if (was === 'kino' && da.some(t => t.filme)) hinweise.push('Spielzeiten kommen von unabhängigen Kinos. Große Ketten sind nicht dabei.');
  if (was === 'termine' && da.length < 5 && ort.land && !['de', 'fr'].includes(ort.land))
    hinweise.push('Für dieses Land kennt die App bisher kaum Termine. Kinos und Ausflüge findet sie trotzdem.');
  $('warnung').textContent = hinweise.join(' ');
  $('warnung').hidden = !hinweise.length;
}

// ---------- Liste ----------
function wann(t) {
  if (t.durchgehend) return 'bis ' + kurz.format(alsDatum(t.bis));
  if (t.anzahl > 1 && t.bis === t.datum) return `${t.anzahl}-mal an diesem Tag`;
  if (t.anzahl > 1) return `${t.anzahl} Termine bis ${kurz.format(alsDatum(t.bis))}`;
  return '';
}
function einzelheiten(t) {
  const box = el('div', '', 'mehr');
  const adresse = [t.strasse, t.stadt].filter(Boolean).join(', ');
  if (adresse) box.append(el('p', adresse));
  if (t.zeiten) box.append(el('p', 'Öffnungszeiten: ' + t.zeiten));
  if (t.text) box.append(el('p', t.text.length > 700 ? t.text.slice(0, 700).trimEnd() + ' …' : t.text, 'text'));
  if (t.preis) box.append(el('p', 'Preis: ' + t.preis.slice(0, 300)));
  if (t.filme) box.append(filmliste(t.filme));
  const links = el('p', '', 'links'), kino = t.kategorie === 'kino' && was === 'kino', haus = haeuser.includes(t);
  if (t.link) links.append(verweis(kino ? 'Zum Programm' : haus ? 'Zum Spielplan' : 'Zur Webseite', t.link));
  if (haus) links.append(verweis('Spielplan suchen', 'https://www.google.com/search?q=' + encodeURIComponent(`Spielplan ${t.titel} ${t.stadt}`)));
  if (kino) links.append(verweis('Spielzeiten suchen', 'https://www.google.com/search?q=' + encodeURIComponent(`Kinoprogramm ${t.titel} ${t.stadt}`)));
  if (t.lat !== undefined) links.append(verweis('Route', `https://maps.apple.com/?daddr=${t.ungefaehr
    ? encodeURIComponent([t.ort, t.stadt].filter(Boolean).join(', ')) : `${t.lat},${t.lon}`}`));
  if (links.childNodes.length) box.append(links);
  const q = el('p', 'Quelle: ', 'quelle');
  q.append(t.quelleUrl ? verweis(t.quelle, t.quelleUrl) : t.quelle);
  if (t.lizenz) q.append(' · ', t.lizenzUrl ? verweis(t.lizenz, t.lizenzUrl) : t.lizenz);
  box.append(q);
  return box;
}
function filmliste(filme) {
  const wort = $('suche').value.trim().toLowerCase(), passend = filme.filter(f => f.titel.toLowerCase().includes(wort));
  const ul = el('ul', '', 'filme');
  ul.append(...(passend.length ? passend : filme).map(f => {
    const li = el('li'), zeiten = el('p', '', 'zeiten');
    zeiten.append(...f.zeiten.map(z => z.link ? verweis(z.uhr, z.link) : el('span', z.uhr)));
    li.append(el('strong', f.titel), el('small', [f.dauer && `${f.dauer} Min.`, f.fassung].filter(Boolean).join(' · ')), zeiten);
    return li;
  }));
  return ul;
}
function eintrag(t) {
  const li = el('li'), d = el('details'), s = el('summary'), kopf = el('div');
  const haus = haeuser.includes(t);
  if (was === 'termine' && !haus) s.append(el('time', laeuft(t) ? '' : t.uhrzeit || '–'));
  const wo = [t.ort, t.ort.includes(t.stadt) ? '' : t.stadt].filter(Boolean).join(', ');
  const arten = ARTEN[was], art = was !== 'kino' ? arten[t.kategorie] || arten.weitere
    : t.filme ? `${t.filme.length} ${t.filme.length === 1 ? 'Film' : 'Filme'}` : '';
  kopf.append(el('strong', t.titel), el('span', [wann(t), wo ? `${wo} (${kmText(t)})` : kmText(t),
    was === 'termine' && !haus && !t.uhrzeit && !t.durchgehend && 'ohne Uhrzeit', !haus && art].filter(Boolean).join(' · ')));
  s.append(kopf);
  d.append(s);
  d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) d.append(einzelheiten(t)); });
  li.append(d);
  return li;
}
function abschnitt(titel, liste) {
  const s = el('section'), ul = el('ul');
  ul.append(...liste.map(eintrag));
  if (titel) s.append(el('h2', titel));
  s.append(ul);
  return s;
}
function zeichneListe(treffer) {
  $('liste').classList.toggle('orte', was !== 'termine');
  if (was !== 'termine') return $('liste').replaceChildren(...(treffer.length ? [abschnitt('', treffer)] : []));
  const tage = new Map(), h = heute();
  treffer.filter(t => !laeuft(t)).forEach(t => tage.set(t.datum, [...(tage.get(t.datum) || []), t]));
  const teile = [...tage].map(([tag, l]) => abschnitt((tag === h ? 'Heute, ' : tag === plus(h, 1) ? 'Morgen, ' : '') +
    tagText.format(alsDatum(tag)) + (tag.slice(0, 4) === h.slice(0, 4) ? '' : ' ' + tag.slice(0, 4)), l));
  const lang = treffer.filter(laeuft).sort((a, b) => (a.km ?? 99) - (b.km ?? 99));
  if (lang.length) teile.push(abschnitt('Läuft länger oder regelmäßig', lang));
  const wort = $('suche').value.trim().toLowerCase();
  const nahe = ['alle', 'theater', 'tanz', 'oper', 'buehne'].includes(art) ? haeuser.filter(h => imGebiet(h) && h.titel.toLowerCase().includes(wort)) : [];
  if (nahe.length) teile.push(abschnitt('Theater in der Nähe, direkt zum Spielplan', nahe));
  $('liste').replaceChildren(...teile);
}

// ---------- Karte ----------
function zeichneKarte(treffer) {
  if (!karte) {
    karte = L.map('karte', {zoomControl: false});
    L.control.zoom({position: 'bottomleft', zoomInTitle: 'Näher', zoomOutTitle: 'Weiter weg'}).addTo(karte);
    karte.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'}).addTo(karte);
    karte.setView([ort.lat, ort.lon], 11);
    ebene = L.layerGroup().addTo(karte);
    karte.on('zoomend', () => stecknadeln(karte.treffer || []));
  }
  karte.treffer = treffer;
  karte.closePopup();
  karte.invalidateSize();
  const blick = `${ort.lat},${ort.lon},${gebiet.nurStadt || gebiet.km}`;
  if (karte.blick !== blick) {
    karte.blick = blick;
    karte.fitBounds(L.latLng(ort.lat, ort.lon).toBounds((gebiet.nurStadt ? 8 : gebiet.km) * 2000), {animate: false});
  }
  stecknadeln(treffer);
}
function stecknadeln(treffer) {
  karte.treffer = treffer;
  ebene.clearLayers();
  if (!gebiet.nurStadt) L.circle([ort.lat, ort.lon], {radius: gebiet.km * 1000, color: '#a3203a', weight: 1.5, fillOpacity: .04, interactive: false}).addTo(ebene);
  L.circleMarker([ort.lat, ort.lon], {radius: 7, color: '#fff', weight: 3, fillColor: '#1769d2', fillOpacity: 1, interactive: false}).addTo(ebene);
  const zellen = new Map();                       // nahe beieinander liegende Einträge teilen sich eine Nadel
  for (const t of treffer) {
    if (t.lat === undefined) continue;
    const p = karte.project([t.lat, t.lon]), k = `${Math.floor(p.x / 46)}:${Math.floor(p.y / 46)}`;
    zellen.set(k, [...(zellen.get(k) || []), t]);
  }
  for (const gruppe of zellen.values()) {
    const punkt = [gruppe.reduce((s, t) => s + t.lat, 0) / gruppe.length, gruppe.reduce((s, t) => s + t.lon, 0) / gruppe.length];
    const n = gruppe.length, name = n === 1 ? gruppe[0].titel : `${n} Einträge`;
    const m = L.marker(punkt, {title: name, alt: name, icon: L.divIcon({className: 'nadel' + (n > 1 ? ' viele' : ''), html: n > 1 ? String(n) : '', iconSize: n > 1 ? [36, 36] : [22, 22]})});
    m.on('click', () => {
      const grenzen = L.latLngBounds(gruppe.map(t => [t.lat, t.lon]));
      const breit = grenzen.getNorthWest().distanceTo(grenzen.getSouthEast());
      if (breit > 60 && karte.getZoom() < 17) karte.fitBounds(grenzen.pad(.3), {maxZoom: 17});
      else L.popup({maxWidth: 300, maxHeight: 320}).setLatLng(punkt).setContent(blase(gruppe)).openOn(karte);
    });
    m.addTo(ebene);
  }
}
function blase(gruppe) {
  const box = el('div', '', 'blase'), ul = el('ul');
  ul.append(...gruppe.slice(0, 40).map(eintrag));
  if (gruppe.some(t => t.ungefaehr)) box.append(el('p', 'Lage ungefähr: Ortsmitte'));
  box.append(ul);
  return box;
}

// ---------- Laden ----------
async function ladeHaeuser(punkt, km) {
  const neu = await theaterInDerNaehe(punkt, km).catch(e => { console.error(e); return []; });
  if (punkt !== ort || was !== 'termine' || neu === haeuser) return;
  for (const h of neu) h.km = entfernungKm(punkt, h);
  haeuser = neu.sort((a, b) => a.km - b.km);
  if (!daten.laedt) zeige();
}
async function lade() {
  if (!ort) return;
  const nr = ++ladung, [von, bis] = zeitraum(), km = gebiet.nurStadt ? 20 : gebiet.km;
  if (was === 'termine') ladeHaeuser(ort, km);
  const k = [was, ort.lat.toFixed(3), ort.lon.toFixed(3), km, was === 'termine' ? von + bis : was === 'kino' ? plus(heute(), kinotag) : ''].join('|');
  if (zwischen.has(k)) { daten = zwischen.get(k); return zeige(); }
  daten = {liste: [], fehlt: [], laedt: true};
  $('info').textContent = `${EINHEIT[was][1]} werden geladen …`;
  $('warnung').hidden = true;
  zeige();
  try {
    const neu = was === 'termine' ? await ladeTermine(konfig.eigene, ort, km, von, bis)
      : was === 'kino' ? await ladeKino(ort, km, plus(heute(), kinotag)) : await ladeOrte(ort, km);
    if (nr !== ladung) return;                    // inzwischen wurde etwas anderes gewählt
    for (const t of neu.liste) if (t.lat !== undefined) t.km = entfernungKm(ort, t);
    neu.liste.sort(was === 'termine'
      ? (a, b) => (a.datum + (a.uhrzeit || '99')).localeCompare(b.datum + (b.uhrzeit || '99')) || (a.km ?? 99) - (b.km ?? 99)
      : (a, b) => !!b.filme - !!a.filme || a.km - b.km);
    daten = neu;
    if (!neu.fehlt.length || was === 'orte') zwischen.set(k, neu);
    zeige();
  } catch (e) {
    if (nr !== ladung) return;
    console.error(e);
    daten = {liste: [], fehlt: []};
    zeige();
    $('info').textContent = navigator.onLine ? 'Die Daten konnten nicht geladen werden.' : 'Du bist gerade offline.';
    $('liste').hidden = false;
    $('liste').replaceChildren(knopf('Nochmal versuchen', lade));
  }
}

// ---------- Ort wählen ----------
function meldung(text) { $('ortMeldung').textContent = text; $('ortMeldung').hidden = !text; }
function setzeOrt(neu) {
  ort = neu;
  haeuser = [];
  speicher.setze('ort', ort);
  if (!ort.gps) speicher.setze('zuletzt', [ort, ...speicher.lies('zuletzt', []).filter(o => o.name !== ort.name)].slice(0, 4));
  $('ortName').textContent = ort.name;
  $('standort').setAttribute('aria-pressed', !!ort.gps);
  $('ortswahl').hidden = true;
  $('anderer').setAttribute('aria-expanded', false);
  lade();
}
function position() {
  return new Promise((ok, nein) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => ok({lat: p.coords.latitude, lon: p.coords.longitude}), nein,
      {enableHighAccuracy: false, timeout: 15000, maximumAge: 300000})
    : nein(new Error('ohne Ortung')));
}
async function zumStandort(leise) {
  if (!leise) meldung('Standort wird ermittelt …');
  let p;
  try { p = await position(); } catch (e) {
    if (!leise) meldung(e.code === 1
      ? 'Der Standort ist nicht freigegeben. Am iPhone geht das unter Einstellungen, Datenschutz & Sicherheit, Ortungsdienste, Safari-Websites. Du kannst auch einen Ort eingeben.'
      : 'Der Standort ließ sich nicht ermitteln. Du kannst auch einen Ort eingeben.');
    return;
  }
  if (leise && (!ort?.gps || entfernungKm(p, ort) < 2)) return;   // kaum bewegt oder inzwischen anderer Ort gewählt
  meldung('');
  const wo = await benenne(p).catch(e => { console.error(e); return {name: 'deinen Standort'}; });
  if (leise && !ort?.gps) return;
  setzeOrt({...p, ...wo, gps: true});
}
function zeigeSchnellwahl() {
  const alle = [...speicher.lies('zuletzt', []), ...konfig.schnellwahl];
  const orte = alle.filter((o, i) => alle.findIndex(x => x.name === o.name) === i).slice(0, 5);
  $('treffer').replaceChildren(...orte.map(o => knopf(o.name, () => { meldung(''); setzeOrt({...o, gps: false}); })));
}
async function suche(e) {
  e.preventDefault();
  const text = $('ortFeld').value.trim();
  if (!text) return;
  meldung('Suche läuft …');
  try {
    const orte = await sucheOrt(text, ort?.land);
    if (!orte.length) return meldung(`„${text}“ wurde nicht gefunden.`);
    meldung('');
    $('ortFeld').blur();
    if (orte.length === 1) return setzeOrt(orte[0]);
    $('treffer').replaceChildren(...orte.map(o => knopf(o.name + (o.zusatz ? `, ${o.zusatz}` : ''), () => setzeOrt(o))));
  } catch (f) { console.error(f); meldung('Die Ortssuche antwortet gerade nicht. Versuch es gleich nochmal.'); }
}
let warteKm;
function setzeGebiet(neu) {
  gebiet = {...gebiet, ...neu};
  speicher.setze('gebiet', gebiet);
  zeige();
  clearTimeout(warteKm);
  warteKm = setTimeout(lade, 'km' in neu ? 400 : 0);
}

async function start() {
  konfig = await (await hole('quellen.json')).json();
  $('fuss').append(el('p', 'Angaben ohne Gewähr, bitte vorher beim Veranstalter prüfen. Entfernungen sind Luftlinie. Quelle und Lizenz stehen bei jedem Eintrag.'),
    el('p', 'Dein Standort wird auf etwa einen Kilometer gerundet an die Daten- und Ortsdienste geschickt und sonst nur auf diesem Gerät gespeichert. Die Karte lädt Bilder von OpenStreetMap.'));
  $('standort').addEventListener('click', () => zumStandort(false));
  $('anderer').addEventListener('click', () => {
    const auf = $('ortswahl').hidden;
    $('ortswahl').hidden = !auf;
    $('anderer').setAttribute('aria-expanded', auf);
    if (auf) { zeigeSchnellwahl(); $('ortFeld').focus(); }
  });
  $('ortForm').addEventListener('submit', suche);
  $('nur').addEventListener('click', () => setzeGebiet({nurStadt: true}));
  $('umkreis').addEventListener('click', () => setzeGebiet({nurStadt: false}));
  $('km').addEventListener('input', e => setzeGebiet({km: +e.target.value}));
  $('suche').addEventListener('input', () => { if (!daten.laedt) zeige(); });
  $('installieren').hidden = !/iPhone|iPad/.test(navigator.userAgent) || navigator.standalone === true || speicher.lies('hinweisGelesen', false);
  $('installZu').addEventListener('click', () => { speicher.setze('hinweisGelesen', true); $('installieren').hidden = true; });
  const alt = speicher.lies('ort', null);
  setzeOrt(alt || {...konfig.schnellwahl[0], gps: false});
  if (alt?.gps) zumStandort(true);
}
start().catch(e => {
  console.error(e);
  $('info').textContent = 'Die App konnte nicht starten. Bitte die Seite neu laden.';
});
// Nach längerer Pause: Standort und Termine auffrischen
let zuletzt = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { zuletzt = Date.now(); return; }
  if (!ort || Date.now() - zuletzt < 1800e3) return;
  zwischen.clear();
  rohdaten.clear();
  kinosHier.clear();
  haeuserHier.clear();
  lade();
  if (ort.gps) zumStandort(true);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
