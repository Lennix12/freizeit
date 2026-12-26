'use strict';
const $ = id => document.getElementById(id);
const ARTEN = {alle: 'Alles', konzert: 'Konzerte', buehne: 'Bühne und Kino', markt: 'Märkte', sport: 'Sport',
  kurs: 'Kurse', lesung: 'Lesungen', kirche: 'Kirche', weitere: 'Feste und mehr'};
const ZEITEN = {heute: 'Heute', wochenende: 'Wochenende', woche: '7 Tage', monat: '30 Tage', alle: 'Alle Termine'};
const berlin = new Intl.DateTimeFormat('sv', {timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short'});
const tagText = new Intl.DateTimeFormat('de', {timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long'});
const kurz = new Intl.DateTimeFormat('de', {timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric'});

let staedte = [], stadt = null, termine = [], ladung = 0;
let zeit = 'woche', art = 'alle';

const speicher = {
  lies(k, sonst) { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } },
  setze(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privates Surfen */ } }
};
// Das Gebiet wird je Stadt gemerkt: {nurStadt, km}
let gebiet = {nurStadt: false, km: 25};

const heute = () => berlin.format(new Date()).slice(0, 10);
function plus(tag, n) {
  const d = new Date(tag + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const alsDatum = tag => new Date(tag + 'T12:00:00Z');

// ---------- Datenquellen: jede Stadt nennt in staedte.json ihre eigene ----------
async function hole(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ': ' + r.status);
  return r.text();
}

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
    .map(z => Object.fromEntries(kopf.map((k, i) => [k.trim(), (z[i] || '').trim()])));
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
    return {datum, bis: '', uhrzeit, titel: frei(f.SUMMARY || ''), stadt: ort.pop() || '', ort: ort.join(', '),
      kategorie, link: f.URL || '', stand: f.DTSTAMP};
  }).filter(Boolean);
}

async function ladeQuelle(q) {
  if (q.typ === 'csv') return liesCsv(await hole(q.url));
  let fehler;
  for (const basis of q.basis) {   // zweite Adresse nur, wenn die erste nicht antwortet
    try {
      return (await Promise.all(q.dateien.map(async d => liesIcs(await hole(basis + d + '.ics'), d)))).flat();
    } catch (e) { fehler = e; }
  }
  throw fehler;
}

// ---------- Anzeige ----------
function el(name, text, klasse) {
  const e = document.createElement(name);
  if (text) e.textContent = text;
  if (klasse) e.className = klasse;
  return e;
}
function verweis(text, url) {
  const a = el('a', text);
  if (/^https:\/\//.test(url)) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; }
  return a;
}

const entfernung = t => stadt.orte[t.stadt];
function imGebiet(t) {
  const km = entfernung(t);
  if (gebiet.nurStadt) return km === 0;
  return km === undefined ? gebiet.km >= 50 : km <= gebiet.km;   // unbekannte Orte erst bei 50 km
}
function zeitraum() {
  const h = heute(), wt = (alsDatum(h).getUTCDay() + 6) % 7;     // Montag = 0
  if (zeit === 'heute') return [h, h];
  if (zeit === 'wochenende') return [wt === 6 ? h : plus(h, Math.max(0, 5 - wt)), plus(h, 6 - wt)];
  if (zeit === 'woche') return [h, plus(h, 6)];
  if (zeit === 'monat') return [h, plus(h, 29)];
  return [h, '9999-12-31'];
}

function eintrag(t) {
  const li = el('li'), inhalt = el('div'), km = entfernung(t);
  li.append(el('time', t.bis ? 'bis' : t.uhrzeit || '–'), inhalt);
  inhalt.append(verweis(t.titel, t.link));
  const wo = [t.ort, t.ort.includes(t.stadt) ? '' : t.stadt].filter(Boolean).join(', ');
  const weit = km === 0 ? '' : km === undefined ? ' (Entfernung unbekannt)' : ` (${km} km)`;
  inhalt.append(el('p', [t.bis && kurz.format(alsDatum(t.bis)), wo + weit,
    !t.bis && !t.uhrzeit && 'Uhrzeit siehe Link', ARTEN[t.kategorie] || ARTEN.weitere].filter(Boolean).join(' · ')));
  return li;
}
function abschnitt(titel, liste) {
  const s = el('section'), ul = el('ul');
  ul.append(...liste.map(eintrag));
  s.append(el('h2', titel), ul);
  return s;
}

function zeige() {
  const [von, bis] = zeitraum(), wort = $('suche').value.trim().toLowerCase();
  const da = termine.filter(t => imGebiet(t) && t.datum <= bis && (t.bis || t.datum) >= von &&
    (!wort || `${t.titel} ${t.ort} ${t.stadt}`.toLowerCase().includes(wort)));
  const zahl = {alle: da.length};
  da.forEach(t => { zahl[t.kategorie] = (zahl[t.kategorie] || 0) + 1; });
  knoepfe('zeit', ZEITEN, zeit, z => { zeit = z; });
  knoepfe('art', ARTEN, art, a => { art = a; }, zahl);
  $('nur').setAttribute('aria-pressed', gebiet.nurStadt);
  $('umkreis').setAttribute('aria-pressed', !gebiet.nurStadt);
  $('regler').hidden = gebiet.nurStadt;
  $('km').value = gebiet.km;
  $('kmText').textContent = gebiet.km + ' km';

  const treffer = da.filter(t => art === 'alle' || t.kategorie === art);
  const lang = treffer.filter(t => t.bis), tage = new Map();
  treffer.filter(t => !t.bis).forEach(t => tage.set(t.datum, [...(tage.get(t.datum) || []), t]));
  const h = heute(), teile = [...tage].map(([tag, l]) => abschnitt(
    (tag === h ? 'Heute, ' : tag === plus(h, 1) ? 'Morgen, ' : '') + tagText.format(alsDatum(tag)) +
    (tag.slice(0, 4) === h.slice(0, 4) ? '' : ' ' + tag.slice(0, 4)), l));
  if (lang.length) teile.push(abschnitt('Über mehrere Tage', lang));
  $('liste').replaceChildren(...teile);
  $('info').textContent = treffer.length ? treffer.length + (treffer.length === 1 ? ' Termin' : ' Termine')
    : 'Für diese Auswahl ist nichts eingetragen. Ein größerer Umkreis oder Zeitraum zeigt mehr.';
}

function knoepfe(id, werte, aktiv, setze, zahl) {
  const box = $(id);
  if (!box.children.length) for (const w of Object.keys(werte)) {
    const b = el('button');
    b.type = 'button';
    b.dataset.wert = w;
    b.addEventListener('click', () => { setze(w); zeige(); });
    box.append(b);
  }
  for (const b of box.children) {
    const w = b.dataset.wert;
    b.setAttribute('aria-pressed', w === aktiv);
    b.textContent = werte[w] + (zahl ? ` ${zahl[w] || 0}` : '');
    b.hidden = !!zahl && !zahl[w] && w !== 'alle' && w !== aktiv;
  }
}

function fusszeile(stand) {
  const links = el('p');
  links.append(...stadt.links.map(([text, url]) => verweis(text, url)));
  $('fuss').replaceChildren(el('p', stadt.hinweis),
    el('p', (stand ? `Stand: ${kurz.format(alsDatum(stand))}. ` : '') +
      `Entfernungen sind Luftlinie ab ${stadt.name}. Angaben ohne Gewähr, bitte vorher beim Veranstalter prüfen.`), links);
}

async function waehle(id) {
  const nr = ++ladung;
  stadt = staedte.find(s => s.id === id) || staedte[0];
  gebiet = speicher.lies('gebiet-' + stadt.id, {nurStadt: false, km: 25});
  speicher.setze('stadt', stadt.id);
  $('stadt').value = stadt.id;
  document.documentElement.style.setProperty('--hell', stadt.farbe[0]);
  document.documentElement.style.setProperty('--dunkel', stadt.farbe[1]);
  document.querySelector('meta[name=theme-color]').content = stadt.farbe[0];
  termine = [];
  zeige();
  $('info').textContent = 'Termine werden geladen …';
  fusszeile(stadt.stand);
  try {
    const neu = await ladeQuelle(stadt.quelle);
    if (nr !== ladung) return;            // inzwischen wurde eine andere Stadt gewählt
    termine = neu.sort((a, b) => (a.datum + (a.uhrzeit || '99')).localeCompare(b.datum + (b.uhrzeit || '99')));
    const s = neu[0]?.stand;
    fusszeile(s ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : stadt.stand);
    zeige();
  } catch (e) {
    if (nr !== ladung) return;
    console.error(e);
    const nochmal = el('button', 'Nochmal versuchen');
    nochmal.type = 'button';
    nochmal.addEventListener('click', () => waehle(stadt.id));
    $('info').textContent = `Die Termine für ${stadt.name} konnten nicht geladen werden. Bist du online?`;
    $('liste').replaceChildren(nochmal);
  }
}

function setzeGebiet(neu) {
  gebiet = {...gebiet, ...neu};
  speicher.setze('gebiet-' + stadt.id, gebiet);
  zeige();
}

async function start() {
  staedte = JSON.parse(await hole('staedte.json'));
  $('stadt').append(...staedte.map(s => new Option(s.name, s.id)));
  $('stadt').addEventListener('change', e => waehle(e.target.value));
  $('nur').addEventListener('click', () => setzeGebiet({nurStadt: true}));
  $('umkreis').addEventListener('click', () => setzeGebiet({nurStadt: false}));
  $('km').addEventListener('input', e => setzeGebiet({km: +e.target.value}));
  $('suche').addEventListener('input', zeige);
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  $('installieren').hidden = !iphone || navigator.standalone === true || speicher.lies('hinweisGelesen', false);
  $('installZu').addEventListener('click', () => { speicher.setze('hinweisGelesen', true); $('installieren').hidden = true; });
  await waehle(speicher.lies('stadt', staedte[0].id));
}

start().catch(e => {
  console.error(e);
  $('info').textContent = 'Die App konnte nicht starten. Bitte die Seite neu laden.';
});
// Nach längerer Pause im Hintergrund frische Termine holen
let zuletzt = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) zuletzt = Date.now();
  else if (stadt && Date.now() - zuletzt > 3600e3) waehle(stadt.id);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
