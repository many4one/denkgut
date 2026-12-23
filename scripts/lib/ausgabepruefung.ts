// Vergleicht die tatsächlich erzeugten Ausgaben (HTML, PDF, Übernahme, Feed,
// Suchindex) mit dem freigegebenen Paket. Jede Abweichung stoppt die Ausgabe.
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { parse, type HTMLElement } from 'node-html-parser';
import type { Absatz, Beleg, Fassung, Fundstelle, Paket, Quelle, Sammlungsfassung } from '../../src/lib/vertrag.ts';
import type { Plan } from '../../src/lib/adressen.ts';
import { fassungsPraefix, fassungsPdf, sammlungsPraefix, sammlungsPdf } from '../../src/lib/adressen.ts';
import { LIZENZ_TEXT, LIZENZ_URL, TESTHINWEIS } from '../../src/lib/darstellung.ts';
import { kapitel } from '../../src/lib/sammlung.ts';
import { alleDateien, pagefindInhalt } from './werkzeuge.ts';

// ---- Unabhängige Sollwerte ------------------------------------------------
// Die Prüfung rechnet ihre Erwartung bewusst NICHT mit den Darstellungshelfern
// der Vorlagen (src/lib/darstellung.ts), damit ein Fehler dort auffällt.
const SOLL_PRUEFTEXT = {
  zitat: { geprueft: 'Zitat geprüft', 'nicht-verifiziert': 'Zitat nicht verifiziert', 'nicht-anwendbar': 'Zitatprüfung nicht anwendbar' },
  stuetzung: { gestuetzt: 'Stützung: gestützt', unklar: 'Stützung: unklar', widersprochen: 'Stützung: widersprochen', 'nicht-beurteilt': 'Stützung nicht beurteilt' },
  bestaetigung: { bestaetigt: 'Unabhängige Bestätigung: bestätigt', 'keine-gefunden': 'Unabhängige Bestätigung: nach Prüfung keine gefunden', 'nicht-untersucht': 'Unabhängige Bestätigung nicht untersucht' },
} as const;
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const datumSoll = (iso: string) => { const [j, m, t] = iso.split('-').map(Number); return `${t}. ${MONATE[m - 1]} ${j}`; };
function fussnotenNummern(f: Fassung): Map<string, number> {
  const ids: string[] = [];
  for (const ab of f.abschnitte) for (const bl of ab.bloecke) if ('absatz' in bl) for (const sg of bl.absatz.segmente) if ('beleg' in sg && !ids.includes(sg.beleg)) ids.push(sg.beleg);
  return new Map(ids.map((id, i) => [id, i + 1]));
}
function belegeAufloesen(paket: Paket, f: Fassung): { beleg: Beleg; nummer: number; quelle: Quelle; stelle: Fundstelle }[] {
  return [...fussnotenNummern(f)].map(([id, nummer]) => {
    const beleg = f.belege.find((b) => b.id === id)!;
    const quelle = paket.quellen.find((q) => q.id === beleg.fundstelle.quelle)!;
    return { beleg, nummer, quelle, stelle: quelle.fundstellen.find((x) => x.id === beleg.fundstelle.stelle)! };
  });
}
const fundstelleText = (x: Fundstelle) => `S. ${x.seite}, Abschnitt ${x.abschnitt}`;
const pruefstandTexte = (b: Beleg): [string, string, string] => [SOLL_PRUEFTEXT.zitat[b.pruefung.zitat], SOLL_PRUEFTEXT.stuetzung[b.pruefung.stuetzung], SOLL_PRUEFTEXT.bestaetigung[b.pruefung.bestaetigung]];
const absatzKlartext = (a: Absatz, nr?: Map<string, number>) => a.segmente.map((x) => ('text' in x ? x.text : nr ? `[${nr.get(x.beleg)}]` : '')).join('');
const fassungsTexte = (fa: Fassung) => fa.abschnitte.flatMap((a) => a.bloecke.flatMap((b) => ('absatz' in b ? [ws(absatzKlartext(b.absatz))] : [])));
/** Merkmale eines Elements, die in einer Ausgabe ohne Recht nicht vorkommen dürfen. */
const elementMerkmale = (e: Fassung['elemente'][number]) => [e.beschriftung, e.alt, e.datei.split('/').pop()!].filter((x) => x && x.length >= 8);

const reEsc = (x: string) => x.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
const ws = (s: string) => s.replace(/\s+/g, ' ').trim();
const ohneLeer = (s: string) => s.replace(/\s+/g, '');
const dek = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export async function pdfText(pfad: string): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(readFileSync(pfad)), useSystemFonts: false }).promise;
  const seiten: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const inhalt = await (await doc.getPage(i)).getTextContent();
    seiten.push(inhalt.items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join(''));
  }
  await doc.cleanup?.();
  await (doc as unknown as { loadingTask?: { destroy(): Promise<void> } }).loadingTask?.destroy();
  return seiten.join('\n');
}

function html(site: string, pfad: string): HTMLElement | null {
  const p = join(site, pfad.endsWith('/') ? pfad + 'index.html' : pfad);
  return existsSync(p) ? parse(readFileSync(p, 'utf8')) : null;
}

function absatzSichtbar(el: HTMLElement): string {
  const k = parse(el.outerHTML);
  k.querySelectorAll('.absatz__werkzeuge').forEach((x) => x.remove());
  return ws(dek(k.textContent));
}

/** Prüft eine Artikelfassung innerhalb einer Seite (Leseansicht oder Dossierkapitel). */
function pruefeFassungImHtml(f: string[], wo: string, wurzel: HTMLElement, paket: Paket, fassung: Fassung, praefix: string, site: string, medienBasis: string) {
  const nr = fussnotenNummern(fassung);
  // Absätze in Reihenfolge und wortgetreu
  const erwartet = fassung.abschnitte.flatMap((a) => a.bloecke.flatMap((b) => ('absatz' in b ? [b.absatz] : [])));
  const vorhanden = wurzel.querySelectorAll('[data-absatz]').filter((e) => (e.getAttribute('id') ?? '').startsWith(`${praefix}p-`));
  if (vorhanden.map((e) => e.getAttribute('data-absatz')).join('|') !== erwartet.map((a) => a.id).join('|')) {
    f.push(`${wo}: Absätze fehlen, sind doppelt oder vertauscht.`);
  }
  for (const a of erwartet) {
    const el = wurzel.querySelector(`#${praefix}p-${a.id}`);
    if (!el) { f.push(`${wo}: Absatz ${a.id} fehlt.`); continue; }
    if (absatzSichtbar(el) !== ws(absatzKlartext(a, nr))) f.push(`${wo}: Absatz ${a.id} weicht vom freigegebenen Text ab.`);
    // Fußnotenverweise
    const refs = el.querySelectorAll('a.fn-ref');
    const belegeImAbsatz = a.segmente.filter((s) => 'beleg' in s).map((s) => (s as { beleg: string }).beleg);
    if (refs.length !== belegeImAbsatz.length) f.push(`${wo}: Absatz ${a.id} hat ${refs.length} statt ${belegeImAbsatz.length} Fußnotenverweise.`);
    refs.forEach((r, i) => {
      const b = belegeImAbsatz[i];
      if (r.getAttribute('href') !== `#${praefix}fn-${b}`) f.push(`${wo}: Fußnotenverweis ${i + 1} in ${a.id} zeigt auf ${r.getAttribute('href')} statt #${praefix}fn-${b}.`);
      if (ws(r.textContent) !== `[${nr.get(b)}]`) f.push(`${wo}: Fußnotennummer für ${b} falsch.`);
    });
  }
  // Fußnoten mit Fundstelle, Wortlaut, Einschränkung, Prüfstand und Rücksprung
  for (const r of belegeAufloesen(paket, fassung)) {
    const li = wurzel.querySelector(`#${praefix}fn-${r.beleg.id}`);
    if (!li) { f.push(`${wo}: Fußnote ${r.nummer} (${r.beleg.id}) fehlt.`); continue; }
    const t = ws(dek(li.textContent));
    if (li.getAttribute('data-nummer') !== String(r.nummer)) f.push(`${wo}: Fußnote ${r.beleg.id} trägt falsche Nummer.`);
    if (!t.includes(ws(r.quelle.titel))) f.push(`${wo}: Fußnote ${r.nummer}: Quellentitel fehlt.`);
    if (!t.includes(fundstelleText(r.stelle))) f.push(`${wo}: Fußnote ${r.nummer}: Fundstelle fehlt.`);
    if (!t.includes(ws(r.stelle.wortlaut))) f.push(`${wo}: Fußnote ${r.nummer}: Wortlaut fehlt.`);
    if (!t.includes(ws(r.stelle.kontext))) f.push(`${wo}: Fußnote ${r.nummer}: Einschränkung im Kontext fehlt.`);
    const [z, s, b] = pruefstandTexte(r.beleg);
    const werte: Record<string, [string, string]> = { zitat: [z, r.beleg.pruefung.zitat], stuetzung: [s, r.beleg.pruefung.stuetzung], bestaetigung: [b, r.beleg.pruefung.bestaetigung] };
    for (const [feld, [text, wert]] of Object.entries(werte)) {
      const e = li.querySelector(`[data-pruef="${feld}"]`);
      if (!e || e.getAttribute('data-wert') !== wert || !ws(dek(e.textContent)).startsWith(text)) f.push(`${wo}: Fußnote ${r.nummer}: Prüfstand „${feld}“ falsch oder fehlt.`);
    }
    const rueck = li.querySelector('[data-ruecksprung]');
    if (!rueck || rueck.getAttribute('href') !== `#${praefix}fnref-${r.beleg.id}-1` || !wurzel.querySelector(`#${praefix}fnref-${r.beleg.id}-1`)) {
      f.push(`${wo}: Fußnote ${r.nummer}: Rücksprung zum Text fehlt oder zeigt ins Leere.`);
    }
  }
  // Elemente und Rechte
  for (const e of fassung.elemente) {
    const fig = wurzel.querySelectorAll(`[data-element="${e.id}"]`);
    if (e.rechte.html === 'erlaubt') {
      if (fig.length !== 1) { f.push(`${wo}: Element ${e.id} fehlt.`); continue; }
      const src = fig[0].querySelector('img')?.getAttribute('src') ?? '';
      if (!src.startsWith(medienBasis) || !existsSync(join(site, src))) f.push(`${wo}: Element ${e.id} liegt nicht im eigenen Adressbereich.`);
      if (!ws(dek(fig[0].textContent)).includes(ws(e.rechtehinweis))) f.push(`${wo}: Rechtehinweis zu ${e.id} fehlt.`);
      if (fig[0].getAttribute('data-pagefind-ignore') !== 'all') f.push(`${wo}: Element ${e.id} ist nicht vom Suchindex ausgenommen.`);
    }
  }
}

/**
 * @param geheim Werte, die nie in der Website stehen dürfen: Sperrgründe und
 *   -kennungen, Freigabevermerke, Paket- und Arbeitspfade, Benutzer- und Rechnername.
 */
export async function pruefeAusgabe(site: string, paket: Paket, plan: Plan, basisUrl: string, geheim: string[] = []): Promise<string[]> {
  const f: string[] = [];
  const url = (p: string) => new URL(p, basisUrl).href;
  const feed = existsSync(join(site, 'feed.xml')) ? readFileSync(join(site, 'feed.xml'), 'utf8') : '';

  const pruefePdf = async (wo: string, pfad: string, teile: { fassung: Fassung }[], zusatz: string[], verboten: string[] = []) => {
    if (!existsSync(join(site, pfad))) { f.push(`${wo}: PDF fehlt.`); return; }
    const t = ohneLeer(await pdfText(join(site, pfad)));
    let pos = 0;
    let fpos = 0;
    for (const { fassung } of teile) {
      const nr = fussnotenNummern(fassung);
      for (const ab of fassung.abschnitte) for (const bl of ab.bloecke) {
        if ('absatz' in bl) {
          const soll = ohneLeer(absatzKlartext(bl.absatz, nr));
          const i = t.indexOf(soll, pos);
          if (i < 0) f.push(`${wo}: Absatz ${bl.absatz.id} fehlt, ist abgeschnitten oder steht an falscher Stelle.`);
          else pos = i + soll.length;
        } else {
          const e = fassung.elemente.find((x) => x.id === bl.element)!;
          if (e.rechte.pdf !== 'erlaubt') {
            if (!t.includes(ohneLeer(e.auslassung.hinweis))) f.push(`${wo}: Auslassungshinweis für ${e.id} fehlt.`);
            for (const m of elementMerkmale(e)) if (t.includes(ohneLeer(m))) f.push(`${wo}: Element ${e.id} ohne PDF-Recht erscheint im PDF („${m.slice(0, 30)}…“).`);
          }
        }
      }
      // Fußnoten: je Nummer Quelle, Fundstelle, Wortlaut, Einschränkung und Prüfstand in dieser Reihenfolge.
      for (const r of belegeAufloesen(paket, fassung)) {
        for (const [name, soll] of [['Quellentitel', r.quelle.titel], ['Fundstelle', fundstelleText(r.stelle)], ['Wortlaut', r.stelle.wortlaut], ['Einschränkung', r.stelle.kontext], ...pruefstandTexte(r.beleg).map((x) => ['Prüfstand', x])]) {
          const i = t.indexOf(ohneLeer(soll), fpos);
          if (i < 0) f.push(`${wo}: ${name} zu Fußnote ${r.nummer} fehlt im PDF oder steht nicht bei dieser Fußnote.`);
          else fpos = i + ohneLeer(soll).length;
        }
      }
    }
    for (const z of [LIZENZ_TEXT, TESTHINWEIS, ...zusatz]) if (!t.includes(ohneLeer(z))) f.push(`${wo}: PDF ohne Pflichtangabe „${z.slice(0, 40)}…“.`);
    for (const x of verboten) if (t.includes(ohneLeer(x))) f.push(`${wo}: PDF enthält Text einer nicht gebundenen Fassung („${x.slice(0, 40)}…“).`);
  };

  const pruefeUebernahme = (wo: string, pfad: string, teile: { fassung: Fassung }[], zielUrl: string, n: { titel: string; urheber: string[]; nummer: number; datum: string }, verboten: string[] = []) => {
    const doc = html(site, pfad);
    if (!doc) { f.push(`${wo}: Übernahmeseite fehlt.`); return; }
    // Nachweis: Urheber, Titel, Fassung mit Datum und genau die Adresse dieser Fassung
    const sollNachweis = `${n.urheber.join(', ')}: „${n.titel}“, Fassung ${n.nummer} vom ${datumSoll(n.datum)}`;
    for (const art of ['nachweis', 'text', 'html'] as const) {
      const t = ws(dek(dek(doc.querySelector(`[data-uebernahme="${art}"]`)?.textContent ?? '')));
      if (!t.includes(sollNachweis)) f.push(`${wo}: Nachweis (${art}) nennt Urheber, Titel, Fassung oder Datum nicht korrekt.`);
      if (!new RegExp(reEsc(zielUrl) + '(?=[\\s.,<]|$)').test(t)) f.push(`${wo}: Nachweis (${art}) nennt nicht genau die Adresse ${zielUrl}.`);
      for (const x of verboten) if (t.includes(x)) f.push(`${wo}: Übernahme (${art}) enthält Text einer nicht gebundenen Fassung.`);
    }
    const ausnahmenBox = ws(dek(doc.querySelector('[data-uebernahme-ausnahmen]')?.textContent ?? ''));
    for (const { fassung } of teile) for (const e of fassung.elemente) {
      if (e.rechte.uebernahme !== 'erlaubt' && !ausnahmenBox.includes(ws(e.bezeichnung))) f.push(`${wo}: Ausnahme ${e.id} wird nicht genannt.`);
    }
    for (const art of ['text', 'html'] as const) {
      const feld = doc.querySelector(`[data-uebernahme="${art}"]`);
      const t = feld ? ws(dek(feld.textContent)) : '';
      if (!t) { f.push(`${wo}: Übernahme als ${art} fehlt.`); continue; }
      for (const { fassung } of teile) {
        const nr = fussnotenNummern(fassung);
        for (const ab of fassung.abschnitte) for (const bl of ab.bloecke) {
          if ('absatz' in bl) {
            const soll = art === 'text' ? ws(absatzKlartext(bl.absatz, nr)) : ws(absatzKlartext(bl.absatz));
            const tt = art === 'text' ? t : ws(dek(t.replace(/<sup>\[\d+\]<\/sup>/g, '')));
            if (!tt.includes(soll)) f.push(`${wo}: Übernahme (${art}) ohne Absatz ${bl.absatz.id}.`);
          } else {
            const e = fassung.elemente.find((x) => x.id === bl.element)!;
            if (e.rechte.uebernahme !== 'erlaubt') {
              for (const m of elementMerkmale(e)) if (dek(t).includes(ws(m))) f.push(`${wo}: Element ${e.id} ohne Übernahmerecht erscheint in der Übernahme (${art}).`);
              if (/<img\b/i.test(dek(t))) f.push(`${wo}: Übernahme (${art}) enthält ein Bild.`);
              if (!dek(t).includes(ws(e.auslassung.hinweis))) f.push(`${wo}: Auslassungshinweis zu ${e.id} fehlt in der Übernahme (${art}).`);
            }
          }
        }
        for (const r of belegeAufloesen(paket, fassung)) {
          for (const [name, soll] of [['Einschränkung', r.stelle.kontext], ['Quelle', r.quelle.titel], ['Fundstelle', fundstelleText(r.stelle)], ['Wortlaut', r.stelle.wortlaut], ...pruefstandTexte(r.beleg).map((x) => ['Prüfstand', x])]) {
            if (!dek(t).includes(ws(soll))) f.push(`${wo}: Übernahme (${art}) ohne ${name} zu Fußnote ${r.nummer}.`);
          }
        }
      }
      if (!t.includes(zielUrl) || !t.includes('CC BY 4.0') || !t.includes(LIZENZ_URL)) f.push(`${wo}: Übernahme (${art}) ohne vollständigen Nachweis.`);
    }
    if (teile.some((x) => x.fassung.elemente.some((e) => e.rechte.uebernahme !== 'erlaubt')) && !doc.querySelector('[data-uebernahme-ausnahmen]')) {
      f.push(`${wo}: Übernahme nennt die Ausnahmen nicht.`);
    }
  };

  const pruefeSuche = (wo: string, praefix: string, teile: { fassung: Fassung }[], verboten: string[] = []) => {
    const ordner = join(site, praefix, '_pagefind');
    if (!existsSync(join(ordner, 'pagefind.js'))) { f.push(`${wo}: Suchindex im eigenen Adressbereich fehlt.`); return; }
    const inhalt = ws(pagefindInhalt(ordner));
    for (const { fassung } of teile) {
      for (const ab of fassung.abschnitte) for (const bl of ab.bloecke) {
        if ('absatz' in bl) {
          const probe = ws(absatzKlartext(bl.absatz)).slice(0, 60);
          if (!inhalt.includes(probe)) f.push(`${wo}: Absatz ${bl.absatz.id} fehlt im Suchindex.`);
        } else {
          const e = fassung.elemente.find((x) => x.id === bl.element)!;
          if (e.rechte.suche !== 'erlaubt' && elementMerkmale(e).some((m) => inhalt.includes(ws(m)) || inhalt.includes(ws(m).slice(0, 40)))) f.push(`${wo}: Element ${e.id} ohne Suchrecht steht im Suchindex.`);
        }
      }
    }
    for (const x of verboten) if (inhalt.includes(x)) f.push(`${wo}: Suchindex enthält Text einer nicht gebundenen Fassung.`);
  };

  const pruefeFeed = (wo: string, zielUrl: string, teile: { fassung: Fassung }[]) => {
    if (!feed.includes(`<link>${zielUrl}</link>`)) f.push(`${wo}: Feedeintrag fehlt.`);
    for (const { fassung } of teile) {
      for (const e of fassung.elemente) if (e.rechte.feed !== 'erlaubt' && elementMerkmale(e).some((m) => dek(feed).includes(m))) f.push(`${wo}: Element ${e.id} ohne Feedrecht steht im Feed.`);
      for (const ab of fassung.abschnitte) for (const bl of ab.bloecke) {
        if ('absatz' in bl && dek(feed).includes(ws(absatzKlartext(bl.absatz)))) f.push(`${wo}: Volltextabsatz ${bl.absatz.id} steht im Feed.`);
      }
    }
  };

  const pflicht = (wo: string, doc: HTMLElement, zielUrl: string) => {
    const t = ws(dek(doc.textContent));
    if (!t.includes(TESTHINWEIS)) f.push(`${wo}: Kennzeichnung als fiktiver Test fehlt.`);
    if (!doc.querySelector(`a[rel="license"][href="${LIZENZ_URL}"]`)) f.push(`${wo}: Lizenzangabe fehlt.`);
    const u = doc.querySelector('[data-meta="url"] a');
    if (!u || u.getAttribute('href') !== zielUrl) f.push(`${wo}: Zitierbare Adresse fehlt oder ist falsch.`);
    if (doc.querySelector('link[rel="canonical"]')?.getAttribute('href') !== zielUrl) f.push(`${wo}: Kanonische Adresse fehlt oder zeigt auf eine andere Fassung.`);
    for (const z of doc.querySelectorAll('[data-zitat-url]')) {
      const id = z.getAttribute('data-zitat-kopie');
      if (z.getAttribute('data-zitat-url') !== `${zielUrl}#${id}`) f.push(`${wo}: Zitier-Adresse für Absatz ${id} falsch.`);
    }
  };

  // Artikelfassungen
  for (const { werk, fassung } of plan.artikel) {
    const p = fassungsPraefix(werk, fassung);
    const wo = `Ausgabe ${fassung.id}`;
    const doc = html(site, p);
    if (!doc) { f.push(`${wo}: Leseansicht fehlt.`); continue; }
    const art = doc.querySelector(`article[data-fassung="${fassung.id}"]`);
    if (!art) { f.push(`${wo}: Artikel trägt nicht die erwartete Fassung.`); continue; }
    pflicht(wo, doc, url(p));
    if (!ws(dek(doc.querySelector('[data-meta="fassung"]')?.textContent ?? '')).startsWith(`Fassung ${fassung.nummer} vom`)) f.push(`${wo}: Fassungsangabe falsch.`);
    if (fassung.aenderung && !ws(dek(doc.querySelector('[data-aenderung]')?.textContent ?? '')).includes(ws(fassung.aenderung.erlaeuterung))) f.push(`${wo}: Änderungserklärung fehlt.`);
    pruefeFassungImHtml(f, wo, art, paket, fassung, '', site, `${p}medien/`);
    const teile = [{ fassung }];
    if (fassung.ausgaben.includes('pdf')) await pruefePdf(`${wo} (PDF)`, fassungsPdf(werk, fassung), teile, [url(p), `Fassung ${fassung.nummer}`]);
    if (fassung.ausgaben.includes('uebernahme')) pruefeUebernahme(`${wo} (Übernahme)`, `${p}uebernahme/`, teile, url(p), { titel: fassung.titel, urheber: fassung.urheber, nummer: fassung.nummer, datum: fassung.datum });
    if (fassung.ausgaben.includes('suche')) pruefeSuche(`${wo} (Suche)`, p, teile);
    if (fassung.ausgaben.includes('feed')) pruefeFeed(`${wo} (Feed)`, url(p), teile);
  }

  // Sammlungen: genau die gebundenen Fassungen, nichts anderes
  for (const { sammlung, fassung: sf } of plan.sammlungen) {
    const p = sammlungsPraefix(sammlung, sf);
    const wo = `Ausgabe ${sf.id}`;
    const doc = html(site, p);
    if (!doc) { f.push(`${wo}: Leseansicht fehlt.`); continue; }
    pflicht(wo, doc, url(p));
    const kap = kapitel(paket, sf);
    // Texte anderer Fassungen der enthaltenen Werke: dürfen in keiner Ausgabe des Dossiers stehen.
    const eigeneTexte = new Set(kap.flatMap((k) => fassungsTexte(k.fassung)));
    const fremd = [...new Set(kap.flatMap((k) => k.werk.fassungen.filter((x) => x.id !== k.fassung.id).flatMap(fassungsTexte)))].filter((x) => !eigeneTexte.has(x));
    for (const k of kap) {
      const hinweis = ws(dek(doc.querySelector(`[data-kapitel-fassung="${k.fassung.id}"]`)?.textContent ?? ''));
      if (!hinweis.includes(`Fassung ${k.fassung.nummer} vom ${datumSoll(k.fassung.datum)}`)) f.push(`${wo}: Kapitel ${k.nummer} nennt die gebundene Fassung nicht korrekt.`);
      const sek = doc.querySelector(`[data-kapitel="${k.fassung.id}"]`);
      if (!sek) { f.push(`${wo}: Kapitel ${k.nummer} enthält nicht die gebundene Fassung ${k.fassung.id}.`); continue; }
      pruefeFassungImHtml(f, `${wo}, Kapitel ${k.nummer}`, sek, paket, k.fassung, k.praefix, site, `${p}medien/`);
      // Kein stiller Austausch: Text anderer Fassungen desselben Werks darf nicht erscheinen.
      const eigene = new Set(k.fassung.abschnitte.flatMap((a) => a.bloecke.flatMap((b) => ('absatz' in b ? [ws(absatzKlartext(b.absatz))] : []))));
      for (const andere of k.werk.fassungen.filter((x) => x.id !== k.fassung.id)) {
        for (const a of andere.abschnitte) for (const b of a.bloecke) {
          if ('absatz' in b && !eigene.has(ws(absatzKlartext(b.absatz))) && ws(dek(doc.textContent)).includes(ws(absatzKlartext(b.absatz)))) {
            f.push(`${wo}: enthält Text aus ${andere.id}, obwohl ${k.fassung.id} gebunden ist.`);
          }
        }
      }
    }
    if (sf.ausgaben.includes('pdf')) await pruefePdf(`${wo} (PDF)`, sammlungsPdf(sammlung, sf), kap, [url(p), ...kap.map((k) => `Fassung ${k.fassung.nummer}`)], fremd);
    if (sf.ausgaben.includes('uebernahme')) pruefeUebernahme(`${wo} (Übernahme)`, `${p}uebernahme/`, kap, url(p), { titel: sf.titel, urheber: sf.urheber, nummer: sf.nummer, datum: sf.datum }, fremd);
    if (sf.ausgaben.includes('suche')) pruefeSuche(`${wo} (Suche)`, p, kap, fremd);
    if (sf.ausgaben.includes('feed')) pruefeFeed(`${wo} (Feed)`, url(p), kap);
  }

  // Gesperrte Fassungen: ihr eigener Text darf nirgends in der Website stehen.
  const veroeffentlichteTexte = new Set(
    [...plan.artikel.map((a) => a.fassung), ...plan.sammlungen.flatMap((s) => kapitel(paket, s.fassung).map((k) => k.fassung))]
      .flatMap((fa) => fa.abschnitte.flatMap((a) => a.bloecke.flatMap((b) => ('absatz' in b ? [ws(absatzKlartext(b.absatz))] : [])))),
  );
  const gesperrteTexte = paket.werke.flatMap((w) => w.fassungen.filter((fa) => plan.gesperrt.has(fa.id)))
    .flatMap((fa) => fa.abschnitte.flatMap((a) => a.bloecke.flatMap((b) => ('absatz' in b ? [ws(absatzKlartext(b.absatz))] : []))))
    .filter((t) => !veroeffentlichteTexte.has(t));
  const textdateien = alleDateien(site).filter((d) => ['.html', '.xml', '.json', '.js', '.txt', '.css'].includes(extname(d)));
  const gesamt = textdateien.map((d) => ws(dek(readFileSync(d, 'utf8')))).join('\n') + '\n' + ws(pagefindInhalt(site));
  for (const t of gesperrteTexte) if (gesamt.includes(t)) f.push(`Gesperrter Text erscheint in der Website: „${t.slice(0, 50)}…“`);
  // Weitere Spuren gesperrter Fassungen: Kennung, Adressbereich, Kurzfassung, Änderungserklärung.
  const veroeffentlicht = [...plan.artikel.map((a) => a.fassung), ...plan.sammlungen.map((s) => s.fassung as Sammlungsfassung | Fassung)];
  const offenGesamt = veroeffentlicht.map((x) => ws(`${x.kurzfassung} ${'aenderung' in x && x.aenderung ? x.aenderung.erlaeuterung : ''}`)).join('\n');
  for (const e of plan.verzeichnis.filter((v) => plan.gesperrt.has(v.fassung) || (!v.veroeffentlicht && v.art !== 'entfernt'))) {
    if (plan.artikel.some((a) => a.fassung.id === e.fassung) || plan.sammlungen.some((x) => x.fassung.id === e.fassung)) continue;
    if (gesamt.includes(`data-fassung="${e.fassung}"`) || gesamt.includes(`data-kapitel="${e.fassung}"`)) f.push(`Kennung der nicht veröffentlichten Fassung ${e.fassung} erscheint in der Website.`);
    for (const pr of e.direkt) if (gesamt.includes(`"${pr}`) || gesamt.includes(`>${pr}`)) f.push(`Website verweist auf den Adressbereich ${pr} einer nicht veröffentlichten Fassung.`);
  }
  for (const fa of [...paket.werke.flatMap((w) => w.fassungen), ...paket.sammlungen.flatMap((x) => x.fassungen as (Fassung | Sammlungsfassung)[])].filter((x) => plan.gesperrt.has(x.id))) {
    for (const t of [fa.kurzfassung, 'aenderung' in fa && fa.aenderung ? fa.aenderung.erlaeuterung : ''].filter((x) => x && x.length >= 20)) {
      if (!offenGesamt.includes(ws(t)) && gesamt.includes(ws(t))) f.push(`Kurzfassung oder Änderungserklärung der gesperrten Fassung ${fa.id} erscheint in der Website.`);
    }
  }
  for (const d of alleDateien(site).filter((x) => extname(x) === '.pdf')) {
    const pt = ohneLeer(await pdfText(d));
    for (const t of gesperrteTexte) if (pt.includes(ohneLeer(t))) f.push(`Gesperrter Text erscheint in ${d.slice(site.length)}.`);
  }

  // Keine internen Angaben in der Webausgabe
  for (const d of textdateien) {
    const t = readFileSync(d, 'utf8');
    { const i = interneAngabe(t); if (i) f.push(`Interne Angabe („${i}“) in ${d.slice(site.length)}.`); }
    for (const g of geheim.filter((x) => x && x.length >= 6)) if (t.includes(g)) f.push(`Interne Angabe („${g.slice(0, 12)}…“) in ${d.slice(site.length)}.`);
  }
  for (const d of alleDateien(site).filter((x) => extname(x) === '.pdf')) {
    const pt = await pdfText(d);
    for (const g of geheim.filter((x) => x && x.length >= 6)) if (pt.includes(g)) f.push(`Interne Angabe in ${d.slice(site.length)}.`);
  }
  if (existsSync(join(site, 'druckvorlage'))) f.push('Druckvorlagen wurden nicht aus der Website entfernt.');
  return f;
}

/**
 * Spuren lokaler Pfade und interner Arbeitsdateien in einem Text; null, wenn keine.
 * Kodierte Trenner (%2F, %5C, auch doppelt kodiert, \u002F, \x2F, &#x2F;) werden vorher
 * zu / und \ zurückgeführt. Die Arbeitsordner (.denkgut, .protokoll, .sim) zählen nur als
 * eigener Pfadbestandteil: Vor dem Punkt steht kein Zeichen eines Hostnamens (Buchstabe,
 * Ziffer, Bindestrich). So bleibt `https://a0-test.denkgut.eu/` zulässig, während `.denkgut/…`,
 * `/x/.denkgut`, `.denkgut-erzeugt`, `.protokoll.jsonl` oder `C:\x\.protokoll` erkannt werden.
 */
export function interneAngabe(text: string): string | null {
  let t = text;
  for (let alt = ''; alt !== t;) { alt = t; t = t.replace(/%25/gi, '%'); }
  t = t.replace(/%2f|\\u002f|\\x2f|&#x0*2f;|&#0*47;|&sol;/gi, '/').replace(/%5c|\\u005c|\\x5c|&#x0*5c;|&#0*92;|&bsol;/gi, '\\');
  const m = /\/home\/|\/Users\/|\/Volumes\/|\/private\/var\/|\/tmp\/|[A-Z]:\\[A-Za-z]|(?<![A-Za-z0-9-])\.(?:denkgut|protokoll)(?![A-Za-z0-9])|(?<![A-Za-z0-9-])\.sim[\/\\]|paket\.json|adressbuch|sperrstand|daten\/beispiel/.exec(t);
  return m ? m[0] : null;
}

/** Prüft eine Druckvorlage vor dem PDF-Druck: kein Element ohne PDF-Recht, kein Bild daraus. */
export function pruefeDruckvorlage(site: string, pfad: string, teile: { fassung: Fassung }[]): string[] {
  const f: string[] = [];
  const doc = html(site, pfad);
  if (!doc) return [`Druckvorlage ${pfad} fehlt.`];
  const roh = doc.outerHTML;
  for (const { fassung } of teile) for (const e of fassung.elemente) {
    if (e.rechte.pdf === 'erlaubt') continue;
    if (doc.querySelector(`[data-element="${e.id}"]`)) f.push(`Druckvorlage ${pfad}: Element ${e.id} ohne PDF-Recht ist enthalten.`);
    const datei = e.datei.split('/').pop()!;
    if (roh.includes(datei) || doc.querySelectorAll('img').some((i) => i.getAttribute('alt') === e.alt)) f.push(`Druckvorlage ${pfad}: Bild von ${e.id} ist enthalten.`);
    if (ws(dek(doc.textContent)).includes(ws(e.alt))) f.push(`Druckvorlage ${pfad}: Alternativtext von ${e.id} ist enthalten.`);
  }
  return f;
}
