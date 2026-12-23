// Prüfstelle für das Beispielpaket. Jede Abweichung verhindert die Freigabe der
// betroffenen Ausgabe. Es gibt keine stillen Standardwerte.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, isAbsolute } from 'node:path';
import { sha256, bindungsHash } from './hash.ts';
import {
  AUSGABEN,
  BESTAETIGUNG_WERTE,
  PAKETFORMAT,
  RECHTE_WERTE,
  STUETZUNG_WERTE,
  ZITAT_WERTE,
  type Ausgabe,
  type Fassung,
  type Paket,
  type Quelle,
} from './vertrag.ts';

export interface Befund {
  code: string;
  meldung: string;
  /** Betroffene Fassung (Artikel- oder Sammlungsfassung); fehlt bei Paketfehlern. */
  fassung?: string;
  /** Betroffene Ausgabe; fehlt, wenn alle Ausgaben der Fassung betroffen sind. */
  ausgabe?: Ausgabe;
}

export interface Pruefergebnis {
  befunde: Befund[];
  ok: boolean;
}

const istText = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;

export function normalisiereLeerraum(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Liefert den Text einer Seite aus einer Quelldatei mit Markierungen „=== Seite N ===“. */
export function seitentext(quelltext: string, seite: number): string | null {
  const teile = quelltext.split(/^=== Seite (\d+) ===$/m);
  for (let i = 1; i < teile.length; i += 2) {
    if (Number(teile[i]) === seite) return teile[i + 1] ?? '';
  }
  return null;
}

function sichererPfad(basis: string, rel: string): string | null {
  if (!istText(rel) || isAbsolute(rel)) return null;
  const n = normalize(rel);
  if (n.startsWith('..')) return null;
  return join(basis, n);
}

export function pruefePaket(paket: Paket, paketOrdner: string): Pruefergebnis {
  const befunde: Befund[] = [];
  const f = (b: Befund) => befunde.push(b);

  if (paket?.format !== PAKETFORMAT) {
    f({ code: 'format', meldung: `Unbekanntes Paketformat „${String(paket?.format)}“, erwartet ${PAKETFORMAT}.` });
    return { befunde, ok: false };
  }
  if (paket.fiktiv !== true) {
    f({ code: 'nicht-fiktiv', meldung: 'A0 verarbeitet ausschließlich Pakete mit „fiktiv: true“.' });
    return { befunde, ok: false };
  }

  // --- Dateiliste: Größe und SHA-256 jeder Datei ----------------------------
  const gepruefteDateien = new Set<string>();
  const dateiInhalt = new Map<string, Buffer>();
  for (const d of paket.dateien ?? []) {
    const pfad = sichererPfad(paketOrdner, d.pfad);
    if (!pfad) {
      f({ code: 'datei-pfad', meldung: `Unzulässiger Dateipfad „${d.pfad}“.` });
      continue;
    }
    if (!existsSync(pfad) || !statSync(pfad).isFile()) {
      f({ code: 'datei-fehlt', meldung: `Datei „${d.pfad}“ fehlt.` });
      continue;
    }
    const inhalt = readFileSync(pfad);
    if (inhalt.length !== d.bytes || sha256(inhalt) !== d.sha256) {
      f({ code: 'datei-geaendert', meldung: `Datei „${d.pfad}“ wurde nach der Prüfung verändert (Größe oder SHA-256 weicht ab).` });
      continue;
    }
    gepruefteDateien.add(d.pfad);
    dateiInhalt.set(d.pfad, inhalt);
  }

  // --- Quellen und Fundstellen ------------------------------------------------
  const quellen = new Map<string, Quelle>();
  for (const q of paket.quellen ?? []) {
    if (quellen.has(q.id)) f({ code: 'doppelte-id', meldung: `Quelle „${q.id}“ ist doppelt.` });
    quellen.set(q.id, q);
    for (const feld of ['titel', 'herausgeber', 'datum', 'dokumentnummer', 'datei'] as const) {
      if (!istText(q[feld])) f({ code: 'quelle-feld', meldung: `Quelle „${q.id}“: Feld „${feld}“ fehlt.` });
    }
    if (istText(q.datum) && !istDatum(q.datum)) f({ code: 'datum', meldung: `Quelle „${q.id}“: ungültiges Datum.` });
    if (!gepruefteDateien.has(q.datei)) {
      f({ code: 'quelle-datei', meldung: `Quelle „${q.id}“: Datei „${q.datei}“ ist nicht als geprüfte Datei gelistet.` });
    }
  }

  // --- Artikel ----------------------------------------------------------------
  const fassungen = new Map<string, { werk: string; fassung: Fassung }>();
  const ids = new Set<string>();
  for (const w of paket.werke ?? []) {
    if (ids.has(w.id)) f({ code: 'doppelte-id', meldung: `Werk „${w.id}“ ist doppelt.` });
    ids.add(w.id);
    if (!/^[a-z0-9-]+$/.test(w.slug ?? '')) f({ code: 'slug', meldung: `Werk „${w.id}“: ungültiger Slug.` });
    const nummern = new Set<number>();
    for (const fa of w.fassungen ?? []) {
      if (fassungen.has(fa.id)) f({ code: 'doppelte-id', meldung: `Fassung „${fa.id}“ ist doppelt.`, fassung: fa.id });
      fassungen.set(fa.id, { werk: w.id, fassung: fa });
      if (!Number.isInteger(fa.nummer) || fa.nummer < 1 || nummern.has(fa.nummer)) {
        f({ code: 'fassungsnummer', meldung: `Fassung „${fa.id}“: Nummer fehlt oder ist doppelt.`, fassung: fa.id });
      }
      nummern.add(fa.nummer);
      pruefeFassung(w.id, fa);
    }
  }

  function pruefeFassung(werkId: string, fa: Fassung) {
    const id = fa.id;
    for (const feld of ['titel', 'datum', 'kurzfassung', 'finanzierung', 'methode', 'grenzen', 'ki_einsatz'] as const) {
      if (!istText(fa[feld])) f({ code: 'pflichtfeld', meldung: `Fassung „${id}“: Feld „${feld}“ fehlt.`, fassung: id });
    }
    if (!Array.isArray(fa.urheber) || fa.urheber.length === 0) f({ code: 'pflichtfeld', meldung: `Fassung „${id}“: Urheberschaft fehlt.`, fassung: id });
    if (fa.lizenz !== 'CC-BY-4.0') f({ code: 'lizenz', meldung: `Fassung „${id}“: Lizenz muss CC-BY-4.0 sein.`, fassung: id });
    if (fa.nummer > 1 && (!fa.aenderung || !istText(fa.aenderung.erlaeuterung) || !istText(fa.aenderung.gegenueber))) {
      f({ code: 'aenderung', meldung: `Fassung „${id}“: Eine neue Fassung muss ihre Änderung erklären.`, fassung: id });
    } else if (fa.aenderung) {
      const bezug = paket.werke.find((w) => w.id === werkId)?.fassungen.find((x) => x.id === fa.aenderung!.gegenueber);
      if (!bezug || bezug.nummer >= fa.nummer) f({ code: 'aenderung', meldung: `Fassung „${id}“: Änderung bezieht sich nicht auf eine frühere Fassung desselben Werks.`, fassung: id });
    }
    if (istText(fa.datum) && !istDatum(fa.datum)) f({ code: 'datum', meldung: `Fassung „${id}“: „${fa.datum}“ ist kein gültiges Datum (JJJJ-MM-TT).`, fassung: id });
    for (const [art, liste] of [['Beleg', (fa.belege ?? []).map((b) => b.id)], ['Element', (fa.elemente ?? []).map((e) => e.id)], ['Absatz', (fa.abschnitte ?? []).flatMap((a) => (a.bloecke ?? []).flatMap((b) => ('absatz' in b ? [b.absatz.id] : [])))]] as const) {
      const doppelt = liste.filter((x, i) => liste.indexOf(x) !== i);
      if (doppelt.length) f({ code: 'doppelte-id', meldung: `Fassung „${id}“: ${art} „${doppelt[0]}“ ist doppelt.`, fassung: id });
    }
    pruefeAusgabenliste(id, fa.ausgaben);

    // Belege
    const belege = new Map<string, true>();
    for (const b of fa.belege ?? []) {
      belege.set(b.id, true);
      const wo = `Fassung „${id}“, Beleg „${b.id}“`;
      if (!istText(b.aussage)) f({ code: 'beleg-aussage', meldung: `${wo}: Aussage fehlt.`, fassung: id });
      const q = quellen.get(b.fundstelle?.quelle);
      const st = q?.fundstellen?.find((x) => x.id === b.fundstelle?.stelle);
      if (!q || !st) {
        f({ code: 'fundstelle-fehlt', meldung: `${wo}: Fundstelle fehlt oder ist unbekannt.`, fassung: id });
      } else {
        if (!Number.isInteger(st.seite) || !istText(st.abschnitt) || !istText(st.wortlaut) || !istText(st.kontext)) {
          f({ code: 'fundstelle-unvollstaendig', meldung: `${wo}: Fundstelle braucht Seite, Abschnitt, Wortlaut und Kontext.`, fassung: id });
        }
      }
      const p = b.pruefung as unknown as Record<string, unknown> | undefined;
      const wertOk = (feld: string, erlaubt: readonly string[]) => {
        const v = p?.[feld];
        if (v === undefined || v === null || v === '') {
          f({ code: 'pruefwert-fehlt', meldung: `${wo}: Prüfwert „${feld}“ fehlt.`, fassung: id });
          return false;
        }
        if (!erlaubt.includes(v as string)) {
          f({ code: 'pruefwert-unbekannt', meldung: `${wo}: Prüfwert „${feld}“ hat den unbekannten Wert „${String(v)}“.`, fassung: id });
          return false;
        }
        return true;
      };
      const zOk = wertOk('zitat', ZITAT_WERTE);
      wertOk('stuetzung', STUETZUNG_WERTE);
      const bOk = wertOk('bestaetigung', BESTAETIGUNG_WERTE);
      if (bOk && b.pruefung.bestaetigung === 'keine-gefunden') {
        const bp = b.pruefung.bestaetigung_pruefung;
        if (!bp || !istDatum(bp.datum) || !istText(bp.umfang)) {
          f({ code: 'keine-gefunden-ohne-pruefung', meldung: `${wo}: „keine gefunden“ ist nur nach dokumentierter Prüfung zulässig.`, fassung: id });
        }
      }
      // Automatische Texttreue: nur für „geprüft“ und nur über den Wortlaut.
      if (zOk && b.pruefung.zitat === 'geprueft' && q && st) {
        const inhalt = dateiInhalt.get(q.datei);
        const seite = inhalt ? seitentext(inhalt.toString('utf8'), st.seite) : null;
        if (seite === null) {
          f({ code: 'zitat-seite', meldung: `${wo}: Seite ${st.seite} fehlt in der geprüften Quelldatei.`, fassung: id });
        } else {
          const ns = normalisiereLeerraum(seite);
          if (!ns.includes(normalisiereLeerraum(st.wortlaut))) {
            f({ code: 'zitat-abweichung', meldung: `${wo}: Der als geprüft markierte Wortlaut steht nicht auf Seite ${st.seite}.`, fassung: id });
          }
          const abschnitt = abschnittText(seite, st.abschnitt);
          if (abschnitt === null) {
            f({ code: 'zitat-abschnitt', meldung: `${wo}: Abschnitt ${st.abschnitt} beginnt nicht auf Seite ${st.seite}.`, fassung: id });
          } else if (!normalisiereLeerraum(abschnitt).includes(normalisiereLeerraum(st.wortlaut))) {
            f({ code: 'zitat-abschnitt', meldung: `${wo}: Der Wortlaut steht nicht in Abschnitt ${st.abschnitt}.`, fassung: id });
          }
        }
      }
    }

    // Elemente und Rechte je Ausgabe
    const elemente = new Map<string, true>();
    for (const el of fa.elemente ?? []) {
      elemente.set(el.id, true);
      const wo = `Fassung „${id}“, Element „${el.id}“`;
      if (!gepruefteDateien.has(el.datei)) f({ code: 'element-datei', meldung: `${wo}: Datei ist nicht als geprüfte Datei gelistet.`, fassung: id });
      if (!istText(el.alt)) f({ code: 'element-alt', meldung: `${wo}: Textalternative fehlt.`, fassung: id });
      for (const a of fa.ausgaben ?? []) {
        const r = el.rechte?.[a];
        if (!RECHTE_WERTE.includes(r as never)) {
          f({ code: 'rechte-fehlen', meldung: `${wo}: Recht für ${a} fehlt.`, fassung: id, ausgabe: a });
        } else if (r === 'ungeklaert') {
          f({ code: 'rechte-ungeklaert', meldung: `${wo}: Rechte für ${a} sind ungeklärt.`, fassung: id, ausgabe: a });
        } else if (r === 'nicht-erlaubt') {
          if (a === 'html') {
            f({ code: 'rechte-html', meldung: `${wo}: Ohne Website-Recht darf das Element nicht in der Fassung stehen.`, fassung: id, ausgabe: a });
          } else if (!el.auslassung?.sinn_erhalten || !istText(el.auslassung?.hinweis)) {
            f({ code: 'auslassung-sinn', meldung: `${wo}: Auslassung in ${a} würde den Sinn verfälschen oder ist nicht erklärt.`, fassung: id, ausgabe: a });
          }
        }
      }
    }

    // Verweise im Text
    const benutzt = new Set<string>();
    for (const ab of fa.abschnitte ?? []) {
      for (const bl of ab.bloecke ?? []) {
        if ('element' in bl) {
          if (!elemente.has(bl.element)) f({ code: 'element-verweis', meldung: `Fassung „${id}“: Unbekanntes Element „${bl.element}“.`, fassung: id });
        } else {
          for (const s of bl.absatz.segmente ?? []) {
            if ('beleg' in s) {
              if (!belege.has(s.beleg)) f({ code: 'beleg-verweis', meldung: `Fassung „${id}“: Unbekannter Beleg „${s.beleg}“.`, fassung: id });
              benutzt.add(s.beleg);
            }
          }
        }
      }
    }
    for (const b of belege.keys()) {
      if (!benutzt.has(b)) f({ code: 'beleg-unbenutzt', meldung: `Fassung „${id}“: Beleg „${b}“ wird im Text nicht verwendet.`, fassung: id });
    }
    void werkId;
  }

  function pruefeAusgabenliste(id: string, liste: unknown) {
    if (!Array.isArray(liste) || liste.length === 0) {
      f({ code: 'ausgaben', meldung: `„${id}“: Liste der Ausgaben fehlt.`, fassung: id });
      return;
    }
    for (const a of liste) {
      if (!AUSGABEN.includes(a)) f({ code: 'ausgaben', meldung: `„${id}“: Unbekannte Ausgabe „${String(a)}“.`, fassung: id });
    }
    if (!liste.includes('html')) f({ code: 'ausgaben', meldung: `„${id}“: Ohne HTML-Ausgabe gibt es keine Leseansicht.`, fassung: id });
  }

  // --- Sammlungen: genaue Bindung an Fassungen ---------------------------------
  const sammlungsSlugs = new Set<string>();
  for (const s of paket.sammlungen ?? []) {
    if (ids.has(s.id)) f({ code: 'doppelte-id', meldung: `Sammlung „${s.id}“ ist doppelt.` });
    ids.add(s.id);
    if (!/^[a-z0-9-]+$/.test(s.slug ?? '') || sammlungsSlugs.has(s.slug)) f({ code: 'slug', meldung: `Sammlung „${s.id}“: ungültiger oder doppelter Slug.` });
    sammlungsSlugs.add(s.slug);
    const nummern = new Set<number>();
    for (const sf of s.fassungen ?? []) {
      if (fassungen.has(sf.id) || ids.has(sf.id)) f({ code: 'doppelte-id', meldung: `Sammlungsfassung „${sf.id}“ ist doppelt.`, fassung: sf.id });
      ids.add(sf.id);
      if (!Number.isInteger(sf.nummer) || sf.nummer < 1 || nummern.has(sf.nummer)) f({ code: 'fassungsnummer', meldung: `Sammlungsfassung „${sf.id}“: Nummer fehlt oder ist doppelt.`, fassung: sf.id });
      nummern.add(sf.nummer);
      for (const feld of ['titel', 'datum', 'kurzfassung', 'finanzierung'] as const) {
        if (!istText(sf[feld])) f({ code: 'pflichtfeld', meldung: `Sammlungsfassung „${sf.id}“: Feld „${feld}“ fehlt.`, fassung: sf.id });
      }
      if (istText(sf.datum) && !istDatum(sf.datum)) f({ code: 'datum', meldung: `Sammlungsfassung „${sf.id}“: ungültiges Datum.`, fassung: sf.id });
      if (!Array.isArray(sf.urheber) || sf.urheber.length === 0) f({ code: 'pflichtfeld', meldung: `Sammlungsfassung „${sf.id}“: Urheberschaft fehlt.`, fassung: sf.id });
      if (sf.lizenz !== 'CC-BY-4.0') f({ code: 'lizenz', meldung: `Sammlungsfassung „${sf.id}“: Lizenz muss CC-BY-4.0 sein.`, fassung: sf.id });
      pruefeAusgabenliste(sf.id, sf.ausgaben);
      if (!Array.isArray(sf.teile) || sf.teile.length === 0) {
        f({ code: 'sammlung-leer', meldung: `Sammlung „${sf.id}“ hat keine Teile.`, fassung: sf.id });
      }
      for (const t of sf.teile ?? []) {
        const ziel = fassungen.get(t.fassung);
        if (!ziel || ziel.werk !== t.werk) {
          f({ code: 'falsche-fassung', meldung: `Sammlung „${sf.id}“: Teil verweist auf unbekannte oder fremde Fassung „${t.fassung}“.`, fassung: sf.id });
          continue;
        }
        if (bindungsHash(paket, ziel.fassung) !== t.sha256) {
          f({ code: 'fassung-geaendert', meldung: `Sammlung „${sf.id}“: Fassung „${t.fassung}“ oder ihre Belege/Dateien wurden nach der Bindung verändert.`, fassung: sf.id });
        }
      }
    }
  }

  // Befunde einer Artikelfassung übertragen sich auf jede Sammlung, die sie enthält.
  for (const s of paket.sammlungen ?? []) {
    for (const sf of s.fassungen ?? []) {
      for (const t of sf.teile ?? []) {
        for (const b of befunde.filter((x) => x.fassung === t.fassung && x.code !== 'uebertragen')) {
          if (b.ausgabe && !sf.ausgaben?.includes(b.ausgabe)) continue;
          befunde.push({ code: 'uebertragen', meldung: `Sammlung „${sf.id}“ erbt: ${b.meldung}`, fassung: sf.id, ausgabe: b.ausgabe });
        }
      }
    }
  }

  return { befunde, ok: befunde.length === 0 };
}

/** Echtes Kalenderdatum im Format JJJJ-MM-TT. */
export function istDatum(x: unknown): boolean {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

/** Text eines Abschnitts: von seiner Überschriftzeile bis zur nächsten Überschrift der Seite. */
export function abschnittText(seite: string, abschnitt: string): string | null {
  const zeilen = seite.split('\n').map((z) => z.trim());
  const istUeberschrift = (z: string) => /^(\d+(\.\d+)*\.?|§\s*\d+[a-z]?)\s+\S/.test(z);
  const a = abschnitt.trim();
  const start = zeilen.findIndex((z) => istUeberschrift(z) && (z.startsWith(a + ' ') || z.startsWith(a + '. ')));
  if (start < 0) return null;
  let ende = zeilen.length;
  for (let i = start + 1; i < zeilen.length; i++) if (istUeberschrift(zeilen[i])) { ende = i; break; }
  return zeilen.slice(start, ende).join('\n');
}

export function berichtText(e: Pruefergebnis): string {
  if (e.ok) return 'Paketprüfung: bestanden.';
  return (
    'Paketprüfung: FEHLGESCHLAGEN – betroffene Ausgaben werden nicht freigegeben.\n' +
    e.befunde.map((b) => `  - [${b.code}]${b.ausgabe ? ` (${b.ausgabe})` : ''} ${b.meldung}`).join('\n')
  );
}
