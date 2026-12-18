// Darstellung aus dem Datenvertrag: Fußnotennummern, Klartext, Übernahme.
import type { Absatz, Ausgabe, Beleg, Element, Fassung, Fundstelle, Paket, Quelle, Werk } from './vertrag.ts';
import { BESTAETIGUNG_TEXT, STUETZUNG_TEXT, ZITAT_TEXT } from './vertrag.ts';

export const TESTHINWEIS = 'Fiktiver Test: Alle Inhalte sind erfunden. Keine echte Veröffentlichung.';
export const LIZENZ_NAME = 'CC BY 4.0';
export const LIZENZ_URL = 'https://creativecommons.org/licenses/by/4.0/deed.de';
export const LIZENZ_TEXT = `Lizenz: Creative Commons Namensnennung 4.0 International (${LIZENZ_NAME}), ${LIZENZ_URL}`;

export const datumDe = (iso: string) => {
  const [j, m, t] = iso.split('-').map(Number);
  const monate = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  return `${t}. ${monate[m - 1]} ${j}`;
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Belege in der Reihenfolge ihrer ersten Verwendung, nummeriert ab 1. */
export function fussnotenNummern(f: Fassung): Map<string, number> {
  const m = new Map<string, number>();
  for (const ab of f.abschnitte) for (const bl of ab.bloecke) {
    if ('absatz' in bl) for (const s of bl.absatz.segmente) if ('beleg' in s && !m.has(s.beleg)) m.set(s.beleg, m.size + 1);
  }
  return m;
}

export interface AufgeloesterBeleg {
  beleg: Beleg;
  nummer: number;
  quelle: Quelle;
  stelle: Fundstelle;
}

export function belegeAufloesen(paket: Paket, f: Fassung): AufgeloesterBeleg[] {
  const nr = fussnotenNummern(f);
  return [...nr.entries()].map(([id, nummer]) => {
    const beleg = f.belege.find((b) => b.id === id)!;
    const quelle = paket.quellen.find((q) => q.id === beleg.fundstelle.quelle)!;
    const stelle = quelle.fundstellen.find((s) => s.id === beleg.fundstelle.stelle)!;
    return { beleg, nummer, quelle, stelle };
  });
}

export const fundstelleText = (s: Fundstelle) => `S. ${s.seite}, Abschnitt ${s.abschnitt}`;

export function pruefstandTexte(b: Beleg): [string, string, string] {
  return [ZITAT_TEXT[b.pruefung.zitat], STUETZUNG_TEXT[b.pruefung.stuetzung], BESTAETIGUNG_TEXT[b.pruefung.bestaetigung]];
}

export function absatzKlartext(a: Absatz, nr?: Map<string, number>): string {
  return a.segmente.map((s) => ('text' in s ? s.text : nr ? `[${nr.get(s.beleg)}]` : '')).join('');
}

export function elementFuer(f: Fassung, id: string): Element {
  return f.elemente.find((e) => e.id === id)!;
}

export const elementErlaubt = (e: Element, a: Ausgabe) => e.rechte[a] === 'erlaubt';

export function fussnoteKlartext(r: AufgeloesterBeleg): string {
  const q = r.quelle;
  return `[${r.nummer}] ${q.herausgeber}: ${q.titel}, ${datumDe(q.datum)}, Dokument ${q.dokumentnummer}, ${fundstelleText(r.stelle)}. Wortlaut: „${r.stelle.wortlaut}“. ${r.stelle.kontext} Prüfstand: ${pruefstandTexte(r.beleg).join('; ')}.`;
}

export interface Nachweis {
  titel: string;
  urheber: string[];
  datum: string;
  fassung: number;
  url: string;
}

export function nachweisText(n: Nachweis): string {
  return `${n.urheber.join(', ')}: „${n.titel}“, Fassung ${n.fassung} vom ${datumDe(n.datum)}, Denkgut (fiktiver Test), ${n.url}. ${LIZENZ_TEXT}. Bei Bearbeitung sind Änderungen anzugeben.`;
}

/** Klartext einer Artikelfassung für die Übernahme. Elemente ohne Übernahmerecht werden durch ihren Hinweis ersetzt. */
export function uebernahmeKlartext(paket: Paket, f: Fassung, _n: Nachweis, ueberschriftEbene = '## '): string {
  const nr = fussnotenNummern(f);
  const zeilen: string[] = [];
  for (const ab of f.abschnitte) {
    zeilen.push(`${ueberschriftEbene}${ab.ueberschrift}`, '');
    for (const bl of ab.bloecke) {
      if ('absatz' in bl) zeilen.push(absatzKlartext(bl.absatz, nr), '');
      else {
        const e = elementFuer(f, bl.element);
        if (elementErlaubt(e, 'uebernahme')) zeilen.push(`[Abbildung: ${e.bezeichnung}]`, '');
        else zeilen.push(`[Auslassung: ${e.auslassung.hinweis}]`, '');
      }
    }
  }
  zeilen.push('Belege', '');
  for (const r of belegeAufloesen(paket, f)) zeilen.push(fussnoteKlartext(r));
  return zeilen.join('\n').trim();
}

export function uebernahmeHtml(paket: Paket, f: Fassung, _n: Nachweis, ebene = 2): string {
  const nr = fussnotenNummern(f);
  const teile: string[] = [];
  for (const ab of f.abschnitte) {
    teile.push(`<h${ebene}>${esc(ab.ueberschrift)}</h${ebene}>`);
    for (const bl of ab.bloecke) {
      if ('absatz' in bl) {
        teile.push('<p>' + bl.absatz.segmente.map((s) => ('text' in s ? esc(s.text) : `<sup>[${nr.get(s.beleg)}]</sup>`)).join('') + '</p>');
      } else {
        const e = elementFuer(f, bl.element);
        teile.push(elementErlaubt(e, 'uebernahme') ? `<p>[Abbildung: ${esc(e.bezeichnung)}]</p>` : `<p><em>Auslassung: ${esc(e.auslassung.hinweis)}</em></p>`);
      }
    }
  }
  teile.push(`<h${ebene}>Belege</h${ebene}>`, '<ol>');
  for (const r of belegeAufloesen(paket, f)) teile.push(`<li>${esc(fussnoteKlartext(r).replace(/^\[\d+\] /, ''))}</li>`);
  teile.push('</ol>');
  return teile.join('\n');
}

export const werkFuerFassung = (paket: Paket, fassungId: string): { werk: Werk; fassung: Fassung } => {
  for (const werk of paket.werke) for (const fassung of werk.fassungen) if (fassung.id === fassungId) return { werk, fassung };
  throw new Error(`Fassung ${fassungId} unbekannt`);
};
