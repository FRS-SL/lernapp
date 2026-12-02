/* Prüfungstrainer: Trainingsmodus. Statisch, ohne Framework, ohne externe Aufrufe.
   Fragen und Bilder kommen verschlüsselt (paket.bin) und werden erst nach der Passworteingabe im Browser geöffnet.
   Ablauf: Prüfung → Revier → Themenübersicht → Lernen nach Thema, alle Themen gemischt oder Fehlertraining.
   Lernstand nur in diesem Browser (localStorage, jeder Zugriff in try/catch); die App startet auch ohne.
   Antworten werden bei jeder Anzeige neu gemischt (P2 Nr. 3). Bilder: width/height aus dem Register,
   skaliert wird nur über die Breite mit height:auto (P1 Nr. 4).
   „Problem melden“: Die App kopiert eine Zeile für die Meldeliste und öffnet die Liste per Link in einem neuen Tab;
   sie selbst ruft nichts auf. Der Link kommt nur aus dem Paket (meldeliste); fehlt er, gibt es keinen Meldeknopf. */
'use strict';
(function () {
  const SCHLUESSEL_STAND = 'pruefungstrainer:stand:v1';
  const SCHLUESSEL_THEME = 'pruefungstrainer:theme';
  const SCHLUESSEL_ZULETZT = 'pruefungstrainer:zuletzt';
  const SCHLUESSEL_ZUGANG = 'pruefungstrainer:zugang';  // gemerkter AES-Schlüssel, nur bei „angemeldet bleiben“
  const SCHLUESSEL_GEMELDET = 'pruefungstrainer:gemeldet:v1';  // je Frage der Tag der letzten Meldung von diesem Gerät
  // Arten einer Meldung (Frage 28). Die Zeile hat die Spalten A–K der Meldeliste (Projektplan, „Spalten der
  // Meldeliste“): Zeitpunkt, Art, Anmerkung (leer), Bearbeitung (leer), Kennung, Prüfung, Revier, Thema, Antwort,
  // Option, Build. meldungen_einspielen.py liest sie über die Kopfzeile.
  const MELDEARTEN = ['Antwort falsch', 'Mehrere Antworten richtig', 'Frage unklar', 'Rechtsstand veraltet',
    'Bild fehlerhaft', 'Tippfehler', 'Sonstiges'];
  const MELDELISTE_MUSTER = /^https:\/\/[a-z0-9-]+(-my)?\.sharepoint\.com\/[^\s"<>\\]+$/;  // wie in app_daten.py
  const PAKET = 'paket.bin';
  const KENNUNG = [0x50, 0x54, 0x52, 0x31];  // "PTR1"
  const KOPF = 36;
  const BUCHSTABEN = ['A', 'B', 'C', 'D'];
  const MAX_H_FRAGE = 380;   // px: größte Anzeigehöhe eines Fragebilds, umgerechnet in eine Höchstbreite
  const MAX_H_OPTION = 220;  // px: dasselbe für Antwortbilder
  const STAPEL_RICHTIG = 2;  // so oft in Folge richtig, bis eine Frage den Fehlerstapel verlässt (Plan, Lars 27.11.2026)

  const ansicht = document.getElementById('ansicht');
  const kopfAuswahl = document.getElementById('kopfAuswahl');
  const themeToggle = document.getElementById('themeToggle');
  const themeKnob = document.getElementById('themeKnob');

  let D = null;                       // Datenpaket
  const P = {}, R = {}, T = {}, F = {}; // Prüfungen, Reviere, Themen, Fragen nach ID
  let stand = standLaden();
  let sitzung = null;

  // ---------- Speicher (jeder Zugriff abgesichert)
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) { /* nichts */ } }
  function jsonLesen(k) { try { return JSON.parse(lsGet(k) || 'null'); } catch (e) { return null; } }

  function standLaden() {
    const s = jsonLesen(SCHLUESSEL_STAND);
    if (!s || typeof s !== 'object' || s.v !== 1 || !s.q || typeof s.q !== 'object') return { v: 1, q: {} };
    return s;
  }
  function standSpeichern() {
    if (!lsSet(SCHLUESSEL_STAND, JSON.stringify(stand))) speicherHinweis();
  }
  function speicherHinweis() {
    document.getElementById('speicherHinweis').textContent =
      ' In diesem Browser lässt sich der Lernstand nicht speichern; er gilt nur bis zum Schließen der Seite.';
  }
  function eintrag(id) {
    const e = stand.q[id];
    return (e && typeof e === 'object') ? e : null;
  }
  function imStapel(id) { const e = eintrag(id); return !!(e && e.f); }
  function gelernt(id) { const e = eintrag(id); return !!(e && e.l === 1 && !e.f); }
  function werten(id, richtig) {
    const e = eintrag(id) || { n: 0, r: 0, l: 0, s: 0, f: 0 };
    e.n = (e.n | 0) + 1;
    if (richtig) {
      e.r = (e.r | 0) + 1; e.l = 1; e.s = (e.s | 0) + 1;
      if (e.f && e.s >= STAPEL_RICHTIG) e.f = 0;
    } else {
      e.l = 0; e.s = 0; e.f = 1;
    }
    stand.q[id] = e;
    standSpeichern();
  }

  // ---------- DOM-Hilfen (Texte immer als Textknoten, nie als HTML)
  function h(tag, attrs, ...kinder) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    anhaengen(el, kinder);
    return el;
  }
  function anhaengen(el, k) {
    if (k === null || k === undefined || k === false) return;
    if (Array.isArray(k)) { k.forEach((x) => anhaengen(el, x)); return; }
    el.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
  }
  function ersetzen(el, ...kinder) { el.textContent = ''; anhaengen(el, kinder); }
  function zahl(n) { return n.toLocaleString('de-DE'); }
  function fragenText(n) { return zahl(n) + (n === 1 ? ' Frage' : ' Fragen'); }
  function link(...teile) { return '#/' + teile.map(encodeURIComponent).join('/'); }
  function mischen(a) {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  }
  function balken(anteil, label) {
    const a = Math.max(0, Math.min(1, anteil || 0));
    const i = h('i');
    i.style.width = (a * 100).toFixed(1) + '%';
    return h('div', { class: 'balken', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100,
      'aria-valuenow': Math.round(a * 100), 'aria-label': label }, i);
  }
  function datum(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m[3] + '.' + m[2] + '.' + m[1] : '';
  }

  /* Bild mit Maßen aus dem Register. Die Höchstbreite ergibt sich aus der Höchsthöhe und dem
     Seitenverhältnis; skaliert wird nur über die Breite, die Höhe folgt mit height:auto (P1 Nr. 4). */
  function bildElement(bid, maxH, alt, klasse) {
    const b = D.bilder[bid];
    if (!b) return h('p', { class: 'fehler' }, 'Bild fehlt');
    const img = h('img', { src: 'data:image/png;base64,' + b.d, width: b.w, height: b.h, alt: alt,
      draggable: 'false', 'data-w': b.w, 'data-h': b.h });
    const rahmen = h(klasse === 'option' ? 'span' : 'figure', { class: klasse === 'option' ? 'bild-rahmen' : 'bild' }, img);
    rahmen.style.maxWidth = Math.min(b.w, Math.round(maxH * b.w / b.h)) + 'px';
    return rahmen;
  }

  // ---------- Daten
  function aufbereiten(d) {
    d.reviere.forEach((r) => { R[r.id] = r; });
    d.themen.forEach((t) => { T[t.id] = t; });
    d.fragen.forEach((f) => { F[f.id] = f; });
    d.pruefungen.forEach((p) => {
      p.themenIds = [];
      p.gruppen.forEach((g) => g.themen.forEach((t) => p.themenIds.push(t.id)));
      p.themenSet = new Set(p.themenIds);
      P[p.id] = p;
    });
  }
  /* Fragen einer Prüfung im Revier; mit thema nur die Fragen dieses Themas. */
  function fragenVon(p, r, thema) {
    return D.fragen.filter((f) => f.v.indexOf(r.code) >= 0 &&
      (thema ? f.th.indexOf(thema) >= 0 : f.th.some((t) => p.themenSet.has(t))));
  }
  function themaDerFrage(p, f) {
    const t = f.th.find((x) => p.themenSet.has(x));
    return t ? T[t].titel : '';
  }

  // ---------- Ansichten
  function startAnsicht() {
    const z = jsonLesen(SCHLUESSEL_ZULETZT);
    const zp = z && P[z.p], zr = z && R[z.r];
    return h('section', null,
      h('div', { class: 'abschnitt-kopf' },
        h('h2', null, 'Prüfung wählen'),
        h('p', { class: 'hinweis' }, 'Single-Choice-Fragen mit vier Antworten, eine davon richtig. Gelernt wird nach Themen des Prüfungsprogramms.')),
      (zp && zr) ? h('div', { class: 'grid weiter-grid' },
        h('a', { class: 'card weiterlernen', href: link('p', zp.id, zr.id) },
          h('div', { class: 'glow' }),
          h('span', { class: 'eyebrow' }, 'Weiterlernen'),
          h('h3', null, zp.titel),
          h('span', { class: 'muted' }, zr.titel))) : null,
      h('div', { class: 'grid' }, D.pruefungen.map((p) =>
        h('a', { class: 'card', href: link('p', p.id) },
          h('div', { class: 'glow' }),
          h('h3', null, p.titel),
          h('span', { class: 'muted' }, p.programm),
          h('div', { class: 'revier-zahlen' }, D.reviere.map((r) =>
            h('div', null, h('span', null, r.titel), h('b', null, zahl(fragenVon(p, r).length)))))))));
  }

  function revierAnsicht(p) {
    return h('section', null,
      h('a', { class: 'zurueck', href: '#/' }, '← Prüfungen'),
      h('div', { class: 'abschnitt-kopf' },
        h('h2', null, p.titel + ': Revier wählen'),
        h('p', { class: 'hinweis' }, 'Die Rechtsfragen richten sich nach der Verordnung des Reviers. Fragen ohne Bezug zu einer der beiden Verordnungen gelten für beide Reviere.')),
      h('div', { class: 'grid' }, D.reviere.map((r) => {
        const fr = fragenVon(p, r);
        const g = fr.filter((f) => gelernt(f.id)).length;
        const inhalt = [h('div', { class: 'glow' }), h('h3', null, r.titel), h('span', { class: 'muted' }, r.norm),
          h('div', { class: 'zahl' }, zahl(fr.length), ' ', h('small', null, fr.length === 1 ? 'Frage' : 'Fragen')),
          fr.length ? balken(g / fr.length, 'gelernt') : null,
          h('span', { class: 'muted' }, fr.length ? zahl(g) + ' gelernt' : 'noch keine Fragen')];
        return fr.length ? h('a', { class: 'card', href: link('p', p.id, r.id) }, inhalt) : h('div', { class: 'card aus' }, inhalt);
      })));
  }

  function uebersichtAnsicht(p, r) {
    lsSet(SCHLUESSEL_ZULETZT, JSON.stringify({ p: p.id, r: r.id }));
    const alle = fragenVon(p, r);
    const gel = alle.filter((f) => gelernt(f.id)).length;
    const stapel = alle.filter((f) => imStapel(f.id)).length;
    const regel = 'Eine Frage verlässt den Stapel, wenn sie zweimal in Folge richtig beantwortet wurde.';

    const fehlerInhalt = [h('div', { class: 'glow' }), h('h3', null, 'Fehlertraining'),
      h('div', { class: 'zahl' }, zahl(stapel), ' ', h('small', null, 'im Fehlerstapel')),
      h('span', { class: 'muted' }, stapel ? 'Falsch beantwortete Fragen. ' + regel : 'Der Fehlerstapel ist leer. ' + regel)];

    const gruppen = p.gruppen.map((g) => {
      const liste = g.themen.map((t) => {
        const fr = alle.filter((f) => f.th.indexOf(t.id) >= 0);
        const titel = h('span', { class: 'thema-titel' }, T[t.id].titel, t.ref ? h('span', { class: 'ref' }, t.ref) : null);
        if (!fr.length) {
          return h('li', null, h('div', { class: 'thema leer' }, titel, h('span', { class: 'thema-zahl' }, 'noch keine Fragen')));
        }
        const gt = fr.filter((f) => gelernt(f.id)).length;
        return h('li', null, h('a', { class: 'thema', href: link('p', p.id, r.id, 'thema', t.id) }, titel,
          h('span', { class: 'thema-zahl' }, fragenText(fr.length) + (gt ? ' · ' + zahl(gt) + ' gelernt' : '')),
          balken(gt / fr.length, 'gelernt')));
      });
      return h('div', { class: 'gruppe' },
        h('h3', { class: 'gruppen-titel' }, g.titel),
        liste.length ? h('ul', { class: 'themen-liste' }, liste)
          : h('p', { class: 'muted' }, 'Zu diesem Prüfungsteil gibt es noch keine Fragen.'));
    });

    return h('section', null,
      h('a', { class: 'zurueck', href: link('p', p.id) }, '← Revier wechseln'),
      h('div', { class: 'auswahl-zeile' },
        h('div', { class: 'titel' },
          h('h2', null, p.titel),
          h('span', { class: 'muted' }, 'Revier ' + r.titel + ' (' + r.norm + ') · Prüfungsprogramm ' + p.programm))),
      h('div', { class: 'grid aktionen-grid' },
        h('a', { class: 'card', href: link('p', p.id, r.id, 'alle') },
          h('div', { class: 'glow' }), h('h3', null, 'Alle Themen gemischt'),
          h('div', { class: 'zahl' }, zahl(alle.length), ' ', h('small', null, 'Fragen')),
          balken(alle.length ? gel / alle.length : 0, 'gelernt'),
          h('span', { class: 'muted' }, zahl(gel) + ' gelernt, noch nicht gelernte zuerst')),
        stapel ? h('a', { class: 'card', href: link('p', p.id, r.id, 'fehler') }, fehlerInhalt)
          : h('div', { class: 'card aus' }, fehlerInhalt)),
      gruppen,
      h('div', { class: 'gesamt' },
        h('div', { class: 'gesamt-zeile' },
          h('span', null, 'Gelernt heißt: zuletzt richtig beantwortet und nicht im Fehlerstapel.'),
          zuruecksetzen())));
  }

  function zuruecksetzen() {
    const box = h('div', { class: 'bestaetigen' });
    const grund = () => ersetzen(box, h('button', { type: 'button', class: 'knopf klein', onclick: frage }, 'Lernstand löschen …'));
    const frage = () => ersetzen(box,
      h('span', null, 'Lernstand aller Prüfungen in diesem Browser löschen?'),
      h('button', { type: 'button', class: 'knopf klein primaer', onclick: () => {
        stand = { v: 1, q: {} }; lsDel(SCHLUESSEL_STAND); zeigen();
      } }, 'Ja, löschen'),
      h('button', { type: 'button', class: 'knopf klein', onclick: grund }, 'Abbrechen'));
    grund();
    return box;
  }

  // ---------- Lernen
  function lernListe(p, r, art, thema) {
    const fr = fragenVon(p, r, thema);
    if (art === 'fehler') return mischen(fr.filter((f) => imStapel(f.id))).map((f) => f.id);
    return mischen(fr.filter((f) => !gelernt(f.id))).concat(mischen(fr.filter((f) => gelernt(f.id)))).map((f) => f.id);
  }
  function sitzungStarten(p, r, art, thema, liste, titel) {
    sitzung = { route: location.hash, p, r, art, thema, titel, liste, pos: 0, ergebnisse: [], aktuell: null,
      fertig: false, box: h('div', { class: 'lernen' }) };
  }
  function lernAnsicht(p, r, art, thema) {
    if (!sitzung || sitzung.route !== location.hash) {
      const titel = art === 'thema' ? T[thema].titel : (art === 'fehler' ? 'Fehlertraining' : 'Alle Themen gemischt');
      sitzungStarten(p, r, art, thema, lernListe(p, r, art, thema), titel);
    }
    sitzungZeichnen();
    return sitzung.box;
  }
  function zurUebersicht() { location.hash = link('p', sitzung.p.id, sitzung.r.id); }

  function sitzungZeichnen() {
    const s = sitzung;
    if (!s.liste.length) {
      ersetzen(s.box, lernKopf(false), h('div', { class: 'card frage-karte' }, h('div', { class: 'glow' }),
        h('h3', null, s.art === 'fehler' ? 'Der Fehlerstapel ist leer' : 'Keine Fragen'),
        h('p', { class: 'muted' }, s.art === 'fehler' ? 'Alle falsch beantworteten Fragen wurden inzwischen zweimal in Folge richtig beantwortet.' : 'Zu dieser Auswahl gibt es noch keine Fragen.'),
        h('div', { class: 'ergebnis-aktionen' }, h('a', { class: 'knopf primaer', href: link('p', s.p.id, s.r.id) }, 'Zur Übersicht'))));
      return;
    }
    if (s.fertig) { ergebnisZeichnen(); return; }
    frageZeichnen();
  }

  function lernKopf(mitBeenden) {
    const s = sitzung;
    return h('div', { class: 'lern-kopf' },
      h('div', { class: 'titel' },
        h('a', { class: 'zurueck', href: link('p', s.p.id, s.r.id) }, '← Übersicht'),
        h('div', { class: 'art' }, s.titel)),
      mitBeenden ? h('button', { type: 'button', class: 'knopf klein', onclick: beenden }, 'Runde beenden') : null);
  }

  function frageZeichnen() {
    const s = sitzung;
    const f = F[s.liste[s.pos]];
    if (!s.aktuell || s.aktuell.id !== f.id) s.aktuell = { id: f.id, reihe: mischen([0, 1, 2, 3]), gewaehlt: null, knoepfe: [] };
    const a = s.aktuell;
    const mitBildern = f.o.some((o) => o.b);
    const richtigBisher = s.ergebnisse.filter((e) => e.ok).length;

    a.knoepfe = a.reihe.map((oi, pos) => {
      const o = f.o[oi];
      const inhalt = o.b ? bildElement(o.b, MAX_H_OPTION, 'Antwortbild ' + BUCHSTABEN[pos], 'option')
        : h('span', { class: 'option-text' }, o.t);
      return h('button', { type: 'button', class: 'option', 'data-pos': pos, onclick: () => antworten(pos) },
        h('span', { class: 'buchstabe', 'aria-hidden': 'true' }, BUCHSTABEN[pos]), inhalt);
    });
    a.meldung = h('p', { class: 'rueckmeldung', role: 'status', 'aria-live': 'polite' });
    a.weiter = h('button', { type: 'button', class: 'knopf primaer', hidden: true, onclick: weiter },
      s.pos + 1 < s.liste.length ? 'Weiter' : 'Ergebnis anzeigen');
    const mitMelden = !!meldelisteLink();
    a.meldeKnopf = mitMelden ? h('button', { type: 'button', class: 'knopf klein leise', 'aria-expanded': 'false',
      'aria-controls': 'meldebereich', onclick: meldenUmschalten }, 'Problem melden') : null;
    a.meldeBereich = mitMelden ? h('div', { class: 'melde-bereich', id: 'meldebereich', hidden: true }) : null;

    ersetzen(s.box,
      lernKopf(true),
      h('div', { class: 'lern-fortschritt' },
        h('span', null, 'Frage ' + zahl(s.pos + 1) + ' von ' + zahl(s.liste.length)),
        h('span', null, s.ergebnisse.length ? zahl(richtigBisher) + ' von ' + zahl(s.ergebnisse.length) + ' richtig' : '')),
      balken(s.pos / s.liste.length, 'Fortschritt der Runde'),
      h('article', { class: 'card frage-karte' },
        h('div', { class: 'glow' }),
        s.art === 'thema' ? null : h('div', { class: 'frage-meta' }, h('span', { class: 'themen-name' }, themaDerFrage(s.p, f))),
        h('p', { class: 'frage-text' }, f.t),
        f.b.map((b) => bildElement(b, MAX_H_FRAGE, 'Abbildung zur Frage', 'frage')),
        h('div', { class: 'optionen' + (mitBildern ? ' bilder' : ''), role: 'group', 'aria-label': 'Antworten' }, a.knoepfe),
        a.meldung,
        h('div', { class: 'lern-aktionen' },
          h('span', { class: 'tasten-hinweis' }, 'Tasten 1–4 oder A–D, weiter mit Enter'),
          h('div', { class: 'lern-knoepfe' }, a.meldeKnopf, a.weiter)),
        a.meldeBereich));
    if (a.gewaehlt !== null) zustandZeigen(null);
    if (a.meldenOffen) meldeBereichZeichnen();
  }

  // ---------- Problem melden (Entscheidungslog 02.12.2026, Meldefunktion)
  function meldelisteLink() {
    return (D && typeof D.meldeliste === 'string' && MELDELISTE_MUSTER.test(D.meldeliste)) ? D.meldeliste : '';
  }
  function gemeldetAm(id) {
    const g = jsonLesen(SCHLUESSEL_GEMELDET);
    return (g && typeof g === 'object' && typeof g[id] === 'string') ? g[id] : '';
  }
  function gemeldetMerken(id, tag) {
    let g = jsonLesen(SCHLUESSEL_GEMELDET);
    if (!g || typeof g !== 'object' || Array.isArray(g)) g = {};
    g[id] = tag;
    lsSet(SCHLUESSEL_GEMELDET, JSON.stringify(g));
  }
  function zweistellig(n) { return (n < 10 ? '0' : '') + n; }
  function jetztText() {
    const d = new Date();
    return d.getFullYear() + '-' + zweistellig(d.getMonth() + 1) + '-' + zweistellig(d.getDate()) + ' ' +
      zweistellig(d.getHours()) + ':' + zweistellig(d.getMinutes()) + ':' + zweistellig(d.getSeconds());
  }
  /* Zeile der Meldeliste, Spalten A–K durch Tabulatoren getrennt; C und D bleiben leer. Kein Fragetext (P5).
     Option: Nummer der gewählten Antwort im Paket (= Reihenfolge im Fragenbestand), nicht die Position am Bildschirm. */
  function meldeZeile(art) {
    const s = sitzung, a = s.aktuell, f = F[a.id];
    const thema = (s.thema && T[s.thema]) ? T[s.thema].titel : themaDerFrage(s.p, f);
    const gewaehlt = a.gewaehlt === null ? null : a.reihe[a.gewaehlt];
    return [jetztText(), art, '', '', 'F-' + f.id, s.p.titel, s.r.titel, thema,
      gewaehlt === null ? 'nicht beantwortet' : (gewaehlt === f.r ? 'richtig' : 'falsch'),
      gewaehlt === null ? '' : String(gewaehlt + 1), D.stand]
      .map((x) => String(x).replace(/[\t\r\n]+/g, ' ')).join('\t');
  }
  /* Kopieren im Klick selbst (synchron), damit der Link danach die Liste öffnen darf. */
  function kopieren(text) {
    const aktiv = document.activeElement;
    const t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.setAttribute('aria-hidden', 'true');
    t.style.position = 'fixed';
    t.style.top = '0';
    t.style.left = '-9999px';
    t.style.fontSize = '12pt';
    document.body.appendChild(t);
    let ok = false;
    try {
      t.select();
      t.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
    } catch (e) { ok = false; }
    t.remove();
    if (aktiv && aktiv.focus) aktiv.focus({ preventScroll: true });
    return !!ok;
  }
  function meldenUmschalten() {
    const a = sitzung && sitzung.aktuell;
    if (!a || !a.meldeBereich) return;
    a.meldenOffen = !a.meldenOffen;
    if (!a.meldenOffen) a.meldeStatus = null;
    meldeBereichZeichnen();
    if (a.meldenOffen) {
      const k = a.meldeBereich.querySelector('.melde-art');
      if (k) k.focus({ preventScroll: true });
      a.meldeBereich.scrollIntoView({ block: 'nearest' });
    } else {
      a.meldeKnopf.focus({ preventScroll: true });
    }
  }
  function meldeBereichZeichnen() {
    const a = sitzung.aktuell, link = meldelisteLink();
    a.meldeKnopf.setAttribute('aria-expanded', a.meldenOffen ? 'true' : 'false');
    a.meldeBereich.hidden = !a.meldenOffen;
    if (!a.meldenOffen) { ersetzen(a.meldeBereich); return; }
    const am = gemeldetAm(a.id);
    a.meldeStatusEl = h('div', { class: 'melde-status', role: 'status', 'aria-live': 'polite' });
    ersetzen(a.meldeBereich,
      h('h4', { class: 'melde-titel' }, 'Problem mit dieser Frage melden'),
      h('p', { class: 'muted' }, 'Art wählen: Die App kopiert eine Zeile und öffnet die Meldeliste in einem neuen Tab. ' +
        'Dort die Zeile einfügen und die Anmerkung dazuschreiben. Bitte keinen Fragetext abschreiben, die Kennung genügt.'),
      am ? h('p', { class: 'muted' }, 'Von diesem Gerät zuletzt gemeldet am ' + datum(am) + '.') : null,
      h('div', { class: 'melde-arten' }, MELDEARTEN.map((art) => h('a', { class: 'knopf klein melde-art', href: link,
        target: '_blank', rel: 'noopener noreferrer', onclick: (ev) => melden(art, ev) }, art))),
      a.meldeStatusEl,
      h('div', { class: 'melde-fuss' },
        h('button', { type: 'button', class: 'knopf klein', onclick: meldenUmschalten }, 'Schließen')));
    meldeStatusZeichnen(a);
  }
  function melden(art, ev) {
    const a = sitzung && sitzung.aktuell;
    if (!a) { ev.preventDefault(); return; }
    const zeile = meldeZeile(art);
    gemeldetMerken(a.id, zeile.slice(0, 10));
    if (kopieren(zeile)) {
      a.meldeStatus = { art, zeile, zustand: 'kopiert' };       // der Link öffnet die Liste
    } else {
      ev.preventDefault();                                       // ohne kopierte Zeile die Liste nicht öffnen
      a.meldeStatus = { art, zeile, zustand: 'warten' };
      const setzen = (z) => { if (a.meldeStatus && a.meldeStatus.zeile === zeile) { a.meldeStatus.zustand = z; meldeStatusZeichnen(a); } };
      try {
        navigator.clipboard.writeText(zeile).then(() => setzen('spaeter'), () => setzen('hand'));
      } catch (e) { a.meldeStatus.zustand = 'hand'; }
    }
    setTimeout(() => meldeStatusZeichnen(a), 0);                 // nicht im Klick neu zeichnen
  }
  function meldeStatusZeichnen(a) {
    const st = a.meldeStatus, el = a.meldeStatusEl, link = meldelisteLink();
    if (!el) return;
    if (!st) { ersetzen(el); return; }
    const oeffnen = (text) => h('a', { class: 'knopf klein', href: link, target: '_blank', rel: 'noopener noreferrer' }, text);
    const anleitung = 'In der Meldeliste in Spalte A der ersten freien Zeile einfügen, dann in Spalte C die Anmerkung schreiben.';
    if (st.zustand === 'kopiert') {
      ersetzen(el, h('p', null, h('b', { class: 'gut' }, 'Zeile kopiert (' + st.art + ').'),
        ' Die Meldeliste öffnet sich in einem neuen Tab. ' + anleitung),
        h('div', null, oeffnen('Meldeliste erneut öffnen')));
    } else if (st.zustand === 'spaeter') {
      ersetzen(el, h('p', null, h('b', { class: 'gut' }, 'Zeile kopiert (' + st.art + ').'), ' ' + anleitung),
        h('div', null, oeffnen('Meldeliste öffnen')));
    } else if (st.zustand === 'hand') {
      const feld = h('textarea', { class: 'eingabe melde-zeile', rows: 4, readonly: true, 'aria-label': 'Zeile für die Meldeliste' });
      feld.value = st.zeile;
      feld.addEventListener('focus', () => feld.select());
      ersetzen(el, h('p', null, h('b', null, 'Die Zeile ließ sich nicht automatisch kopieren.'),
        ' Bitte im Feld markieren und kopieren, dann die Meldeliste öffnen. ' + anleitung), feld,
        h('div', null, oeffnen('Meldeliste öffnen')));
    } else {
      ersetzen(el, h('p', { class: 'muted' }, 'Zeile wird kopiert …'));
    }
  }

  function antworten(pos) {
    const s = sitzung;
    const a = s && s.aktuell;
    if (!a || a.gewaehlt !== null || s.fertig) return;
    const f = F[a.id];
    const vorher = imStapel(f.id);
    const ok = a.reihe[pos] === f.r;
    a.gewaehlt = pos;
    werten(f.id, ok);
    s.ergebnisse.push({ id: f.id, ok });
    zustandZeigen({ ok, vorher, nachher: imStapel(f.id) });
  }

  function zustandZeigen(info) {
    const s = sitzung, a = s.aktuell, f = F[a.id];
    const richtigPos = a.reihe.indexOf(f.r);
    a.knoepfe.forEach((b, pos) => {
      b.disabled = true;
      if (pos === richtigPos) b.classList.add('richtig');
      else if (pos === a.gewaehlt) b.classList.add('falsch');
      else b.classList.add('blass');
    });
    if (info) {
      const stapel = !info.ok ? (info.vorher ? 'Die Frage bleibt im Fehlerstapel.' : 'Die Frage kommt in den Fehlerstapel.')
        : (info.vorher && info.nachher ? 'Noch einmal richtig, dann verlässt sie den Fehlerstapel.'
          : (info.vorher ? 'Die Frage verlässt den Fehlerstapel.' : ''));
      a.meldung.className = 'rueckmeldung ' + (info.ok ? 'gut' : 'schlecht');
      ersetzen(a.meldung, h('b', null, info.ok ? 'Richtig.' : 'Falsch.'),
        info.ok ? null : ' Richtig ist ' + BUCHSTABEN[richtigPos] + '.', stapel ? ' ' + stapel : null);
    }
    a.weiter.hidden = false;
    a.weiter.focus({ preventScroll: true });
    const r = a.weiter.getBoundingClientRect();
    if (r.bottom > window.innerHeight || r.top < 0) a.weiter.scrollIntoView({ block: 'nearest' });
  }

  function weiter() {
    const s = sitzung;
    if (!s || !s.aktuell || s.aktuell.gewaehlt === null) return;
    s.pos += 1;
    if (s.pos >= s.liste.length) s.fertig = true;
    sitzungZeichnen();
    if (s.box.getBoundingClientRect().top < 0) s.box.scrollIntoView({ block: 'start' });
  }

  function beenden() {
    if (!sitzung.ergebnisse.length) { zurUebersicht(); return; }
    sitzung.fertig = true;
    sitzungZeichnen();
  }

  function ergebnisZeichnen() {
    const s = sitzung;
    const n = s.ergebnisse.length;
    const ok = s.ergebnisse.filter((e) => e.ok).length;
    const falsche = [...new Set(s.ergebnisse.filter((e) => !e.ok).map((e) => e.id))];
    const offen = s.liste.length - n;
    const stapel = fragenVon(s.p, s.r).filter((f) => imStapel(f.id)).length;
    const wiederholen = () => {
      const alt = s;
      sitzungStarten(alt.p, alt.r, 'wiederholung', alt.thema, mischen(falsche), 'Wiederholung: falsch beantwortete Fragen');
      sitzung.route = alt.route;
      ersetzen(ansicht, sitzung.box);
      sitzungZeichnen();
      window.scrollTo(0, 0);
    };
    const neueRunde = () => { sitzung = null; zeigen(); };
    ersetzen(s.box, lernKopf(false),
      h('div', { class: 'card frage-karte ergebnis' },
        h('div', { class: 'glow' }),
        h('h3', null, 'Ergebnis der Runde'),
        h('div', { class: 'zahl' }, zahl(ok) + ' von ' + zahl(n), ' ', h('small', null, 'richtig (' + Math.round(100 * ok / n) + ' %)')),
        offen > 0 ? h('p', { class: 'muted' }, 'Runde vorzeitig beendet, ' + fragenText(offen) + ' nicht bearbeitet.') : null,
        h('p', { class: 'muted' }, 'Im Fehlerstapel dieser Prüfung: ' + fragenText(stapel) + '.'),
        h('div', { class: 'ergebnis-aktionen' },
          falsche.length ? h('button', { type: 'button', class: 'knopf primaer', onclick: wiederholen }, 'Falsche wiederholen (' + zahl(falsche.length) + ')') : null,
          h('button', { type: 'button', class: 'knopf', onclick: neueRunde }, 'Neue Runde'),
          h('a', { class: 'knopf', href: link('p', s.p.id, s.r.id) }, 'Zur Übersicht'))));
  }

  // ---------- Steuerung
  function teileDerRoute() {
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => {
      try { return decodeURIComponent(x); } catch (e) { return ''; }
    });
  }
  function zeigen() {
    if (!D) return;
    const t = teileDerRoute();
    const p = t[0] === 'p' ? P[t[1]] : null;
    const r = p ? R[t[2]] : null;
    const lernen = !!(p && r && ((t[3] === 'thema' && T[t[4]] && p.themenSet.has(t[4])) || t[3] === 'alle' || t[3] === 'fehler'));
    if (!lernen) sitzung = null;
    let neu;
    if (!p) neu = startAnsicht();
    else if (!r) neu = revierAnsicht(p);
    else if (lernen) neu = lernAnsicht(p, r, t[3], t[3] === 'thema' ? t[4] : null);
    else neu = uebersichtAnsicht(p, r);
    kopfAuswahl.textContent = p ? p.titel + (r ? ' · ' + r.titel : '') : '';
    ersetzen(ansicht, neu);
    window.scrollTo(0, 0);
    ansicht.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', (ev) => {
    const s = sitzung;
    if (!s || s.fertig || !s.aktuell || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const a = s.aktuell;
    if (a.meldenOffen) {                  // Meldebereich offen: Tasten gehören den Knöpfen darin
      if (ev.key === 'Escape') { ev.preventDefault(); meldenUmschalten(); }
      return;
    }
    if (a.gewaehlt === null) {
      if (ev.key.length !== 1) return;
      let i = '1234'.indexOf(ev.key);
      if (i < 0) i = 'abcd'.indexOf(ev.key.toLowerCase());
      if (i >= 0) { ev.preventDefault(); antworten(i); }
    } else if (ev.key === 'ArrowRight' || (ev.key === 'Enter' && !(document.activeElement && document.activeElement.tagName === 'BUTTON'))) {
      ev.preventDefault();
      weiter();
    }
  });

  function themeSetzen(t, merken) {
    document.documentElement.setAttribute('data-theme', t);
    themeToggle.setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
    themeKnob.textContent = t === 'dark' ? '☾' : '☀';
    if (merken) lsSet(SCHLUESSEL_THEME, t);
  }
  themeSetzen(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
  themeToggle.addEventListener('click', () => {
    themeSetzen(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true);
  });

  // ---------- Verschlüsseltes Paket (Phase 6): PBKDF2-SHA-256 → AES-256-GCM, entschlüsselt nur im Browser.
  // Format: verschluesselung.py. Das Passwort wird nie gespeichert; „angemeldet bleiben“ merkt den Schlüssel.
  function b64zuBytes(s) {
    const r = atob(s);
    const b = new Uint8Array(r.length);
    for (let i = 0; i < r.length; i++) b[i] = r.charCodeAt(i);
    return b;
  }
  function bytesZuB64(b) {
    let s = '';
    b.forEach((x) => { s += String.fromCharCode(x); });
    return btoa(s);
  }
  function paketLesen(puffer) {
    const b = new Uint8Array(puffer);
    if (b.length <= KOPF + 16 || KENNUNG.some((x, i) => b[i] !== x)) throw new Error('Paketformat unbekannt');
    return { kopf: b.slice(0, KOPF), runden: new DataView(puffer).getUint32(4), salz: b.slice(8, 24),
      iv: b.slice(24, KOPF), inhalt: b.slice(KOPF) };
  }
  async function schluesselAusPasswort(passwort, p, exportierbar) {
    const basis = await crypto.subtle.importKey('raw', new TextEncoder().encode(passwort.normalize('NFC')),
      'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: p.salz, iterations: p.runden, hash: 'SHA-256' }, basis,
      { name: 'AES-GCM', length: 256 }, exportierbar, ['decrypt']);
  }
  async function oeffnen(schluessel, p) {
    const klar = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: p.iv, additionalData: p.kopf, tagLength: 128 },
      schluessel, p.inhalt);
    return JSON.parse(new TextDecoder().decode(klar));
  }
  async function gemerktOeffnen(p) {
    const s = lsGet(SCHLUESSEL_ZUGANG);
    if (!s) return null;
    try {
      const k = await crypto.subtle.importKey('raw', b64zuBytes(s), 'AES-GCM', false, ['decrypt']);
      return await oeffnen(k, p);
    } catch (e) {
      lsDel(SCHLUESSEL_ZUGANG);   // Passwort geändert oder Eintrag beschädigt: neu anmelden
      return null;
    }
  }

  function anmeldeAnsicht(p) {
    const feld = h('input', { type: 'password', id: 'passwort', class: 'eingabe', autocomplete: 'current-password',
      autocapitalize: 'off', spellcheck: 'false' });
    const merken = h('input', { type: 'checkbox', id: 'merken' });
    const knopf = h('button', { type: 'submit', class: 'knopf primaer' }, 'Öffnen');
    const meldung = h('p', { class: 'fehler anmelde-meldung', role: 'alert' });
    const absenden = async (ev) => {
      ev.preventDefault();
      if (!feld.value) { meldung.textContent = 'Bitte das Passwort eingeben.'; feld.focus(); return; }
      knopf.disabled = true;
      knopf.textContent = 'Wird geöffnet …';
      meldung.textContent = '';
      try {
        const k = await schluesselAusPasswort(feld.value, p, merken.checked);
        const d = await oeffnen(k, p);
        if (merken.checked) lsSet(SCHLUESSEL_ZUGANG, bytesZuB64(new Uint8Array(await crypto.subtle.exportKey('raw', k))));
        feld.value = '';
        starten(d);
      } catch (e) {
        const falsch = !!(e && e.name === 'OperationError');
        if (!falsch) console.warn('Öffnen fehlgeschlagen:', e);
        meldung.textContent = falsch ? 'Das Passwort stimmt nicht.' : 'Die Fragen konnten nicht geöffnet werden.';
        knopf.disabled = false;
        knopf.textContent = 'Öffnen';
        feld.select();
      }
    };
    const form = h('form', { class: 'card anmelden', novalidate: true, onsubmit: absenden },
      h('div', { class: 'glow' }),
      h('h2', null, 'Anmelden'),
      h('p', { class: 'muted' }, 'Die Fragen sind verschlüsselt und werden erst in diesem Browser geöffnet.'),
      h('label', { for: 'passwort', class: 'feld-titel' }, 'Passwort'),
      feld,
      h('label', { class: 'merken' }, merken, h('span', null, 'Auf diesem Gerät angemeldet bleiben')),
      meldung,
      h('div', { class: 'ergebnis-aktionen' }, knopf));
    setTimeout(() => feld.focus(), 0);
    return form;
  }

  function starten(d) {
    D = d;
    aufbereiten(d);
    document.getElementById('standFragen').textContent = ' Fragenstand ' + datum(d.stand) + '.';
    document.getElementById('abmelden').hidden = !lsGet(SCHLUESSEL_ZUGANG);
    zeigen();
  }

  async function laden() {
    if (!window.crypto || !window.crypto.subtle) {
      ersetzen(ansicht, h('p', { class: 'fehler' },
        'Dieser Browser kann die Fragen nicht öffnen. Die Seite muss über eine sichere Verbindung (https) aufgerufen werden.'));
      return;
    }
    let p;
    try {
      const a = await fetch(PAKET, { cache: 'no-cache' });
      if (!a.ok) throw new Error('HTTP ' + a.status);
      p = paketLesen(await a.arrayBuffer());
    } catch (e) {
      console.warn('Paket nicht geladen:', e);
      ersetzen(ansicht, h('p', { class: 'fehler' }, 'Die Fragen konnten nicht geladen werden. Bitte die Seite neu laden.'));
      return;
    }
    const d = await gemerktOeffnen(p);
    if (d) starten(d);
    else ersetzen(ansicht, anmeldeAnsicht(p));
  }

  document.getElementById('abmelden').addEventListener('click', () => {
    lsDel(SCHLUESSEL_ZUGANG);
    location.reload();
  });
  if (!lsSet('pruefungstrainer:probe', '1')) speicherHinweis(); else lsDel('pruefungstrainer:probe');
  window.addEventListener('hashchange', zeigen);
  laden();
})();
