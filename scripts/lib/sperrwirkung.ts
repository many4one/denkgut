// Prüft von außen, ob eine Sperre wirkt: alle Dateien im Adressbereich der
// Fassung und ihrer Sammlungen, Nebenformen der Adressen, geteilte Ausgaben.
//
// Zwei Schritte: Vor der Sperre („offen“) wird belegt, welche Dateien lesbar sind und
// wo der Kontrolltext steht (Vorher-Nachweis). Nach der Sperre muss jede dieser Dateien
// eine eindeutige 403 liefern. Varianten der Adressen werden getrennt bewertet. Eine
// Vergleichsfassung muss lesbar bleiben. Serverfehler, Weiterleitungen, fehlende Dateien
// und bloße Anmeldung sind nie ein Erfolg.
export type Art = 'datei' | 'variante' | 'genau' | 'geteilt' | 'vergleich' | 'kontrolle';
export interface Pruefzeile { url: string; art: Art; status: number; quelle: string; kontrolltext: boolean; verboten: boolean; bewertung: 'gesperrt' | 'OFFEN' | 'UNKLAR' | 'erreichbar' | 'FEHLT' | 'login' | 'info' }

export interface VorherNachweis {
  format: 'denkgut-a0/pruefung-vorher/v1';
  basis: string;
  fassung: string;
  zeit: string;
  kontrolltexte: string[];
  /** Dateien, die vor der Sperre nachweislich mit 200 auslieferten. */
  lesbar: string[];
  /** Davon mit Kontrolltext. */
  mitKontrolltext: string[];
}

export interface Ergebnis {
  zeilen: Pruefzeile[];
  /** Zahl der Zeilen, die das Ziel des Modus verfehlen (0 = bestanden). */
  offen: number;
  mitInhalt: number;
  bestanden: boolean;
  fehlschlaege: string[];
  hinweise: string[];
  vorher?: VorherNachweis;
}

interface Verzeichnis { fassungen: { fassung: string; direkt: string[]; abgeleitet: { praefix: string }[]; frueher?: string[]; geteilt?: { pfad: string; art: string }[]; sperrpfade_gezielt: ({ praefix: string } | { genau: string })[] }[] }

export function varianten(pfad: string): string[] {
  const v = new Set<string>([pfad]);
  v.add(pfad.toUpperCase());
  v.add(pfad.replace(/\/$/, ''));
  v.add(pfad.endsWith('/') ? pfad + 'index.html' : pfad);
  v.add(pfad.replace(/\//g, '//'));
  v.add(pfad.replace(/e/g, '%65'));
  v.add(pfad.replace(/^\/([a-z]+)\//, '/$1/./'));
  v.add(pfad.replace(/^\/([a-z]+)\//, '/$1/x/../'));
  v.add(pfad + '?v=1');
  // Kodierte Trennzeichen und Punktsegmente
  v.add(pfad.replace(/\/(f\d+\/)$/, '%2F$1'));
  v.add(pfad.replace(/\/(f\d+\/)$/, '%5C$1'));
  v.add(pfad.replace(/\/(f\d+\/)$/, '\\$1'));
  v.add(pfad.replace(/^\/([a-z]+)\//, '/$1/x/%2e%2e/'));
  v.add(pfad.replace(/^\/([a-z]+)\//, '/$1%2F'));
  return [...v];
}

export async function pruefeSperrwirkung(o: {
  basis: string; headers: Record<string, string>; verzeichnis: Verzeichnis; dateien: string[]; fassung: string; kontrolltexte: string[]; erwartetGesperrt: boolean;
  /** Offene Kontrolladresse: muss 200 liefern, sonst ist eine 403 kein Sperrnachweis (z. B. Zugangsschutz lehnt ab). */
  positivkontrolle?: string;
  /** Gesperrt: Vorher-Nachweis aus dem offenen Lauf. Diese Dateien müssen jetzt 403 liefern. */
  vorher?: VorherNachweis;
  /** Gesperrt: Fassung, die weiter lesbar sein muss (200 und ihr Kontrolltext). */
  vergleich?: { fassung: string; kontrolltexte: string[] };
  /** Offen: Texte, die nirgends mehr vorkommen dürfen (alter Text nach Freigabe einer bereinigten Fassung). */
  verboteneTexte?: string[];
}): Promise<Ergebnis> {
  const kontrolle = o.positivkontrolle ?? '/ueber/';
  const zeilen: Pruefzeile[] = [];
  const fehlschlaege: string[] = [];
  const hinweise: string[] = [];
  const norm = (t: string) => t.replace(/\s+/g, '');
  const kontrolltexte = o.kontrolltexte.length ? o.kontrolltexte : (o.vorher?.kontrolltexte ?? []);
  const belegt = new Set<string>();

  async function abruf(u: string) {
    const r = await fetch(o.basis + u, { headers: o.headers, redirect: 'manual' });
    const body = Buffer.from(await r.arrayBuffer());
    let text = body.toString('utf8');
    if (u.includes('_pagefind/') && /\.pf_/.test(u)) { try { text = (await import('node:zlib')).gunzipSync(body).toString('utf8'); } catch { /* unkomprimiert */ } }
    if (u.endsWith('.pdf') && r.status === 200) {
      const { pdfText } = await import('./ausgabepruefung.ts');
      const tmp = (await import('node:os')).tmpdir() + `/dg-pruef-${process.pid}-${zeilen.length}.pdf`;
      (await import('node:fs')).writeFileSync(tmp, body);
      // Kein lesbares PDF: Rohtext behalten. Die Antwort ist 200 und zählt damit ohnehin nicht als gesperrt.
      try { text = await pdfText(tmp); } catch { /* unlesbar */ }
    }
    const login = r.status === 401 || ((r.status === 302 || r.status === 303 || r.status === 307) && /cdn-cgi\/access|\/login/.test(r.headers.get('location') ?? ''));
    return { status: r.status, text: norm(text), login, quelle: r.headers.get('x-sim-quelle') ?? r.headers.get('cf-mitigated') ?? '' };
  }

  const k = await abruf(kontrolle);
  if (k.status !== 200) throw new Error(`Positivkontrolle ${kontrolle} liefert ${k.status} statt 200. Anmeldung, Gesamtsperre oder Ausfall? Ohne lesbare Kontrolladresse ist keine Messung eindeutig.`);
  const e = o.verzeichnis.fassungen.find((x) => x.fassung === o.fassung);
  if (!e) throw new Error(`Fassung ${o.fassung} nicht im Verzeichnis.`);
  if (o.vorher && o.vorher.fassung !== o.fassung) throw new Error(`Vorher-Nachweis gilt für ${o.vorher.fassung}, nicht für ${o.fassung}.`);

  const praefixe = [...e.direkt, ...e.abgeleitet.map((a) => a.praefix), ...(e.frueher ?? [])];
  const ziele = new Map<string, Art>();
  for (const d of o.vorher?.lesbar ?? []) ziele.set(d, 'datei');
  for (const p of praefixe) for (const d of o.dateien.filter((x) => x.startsWith(p))) if (!ziele.has(d)) ziele.set(d, 'datei');
  for (const sp of e.sperrpfade_gezielt) if ('genau' in sp && !ziele.has(sp.genau)) ziele.set(sp.genau, 'genau');
  for (const p of praefixe) for (const v of varianten(p)) if (!ziele.has(v)) ziele.set(v, 'variante');
  // Geteilte Seiten (Start, Listen): dürfen lesbar sein, aber nie den alten Text zeigen.
  for (const g of e.geteilt ?? []) if (!ziele.has(g.pfad)) ziele.set(g.pfad, 'geteilt');
  if (![...ziele.values()].some((a) => a === 'datei')) throw new Error(`Für ${o.fassung} wurden keine Dateien gefunden; ohne geprüfte Dateien kein Nachweis.`);
  if (o.erwartetGesperrt && !o.vorher) hinweise.push('Ohne Vorher-Nachweis: Es ist nicht belegt, dass diese Adressen vor der Sperre lesbar waren.');

  for (const [u, art] of ziele) {
    const a = await abruf(u);
    const treffer = kontrolltexte.filter((t) => a.text.includes(norm(t)));
    const kontrolltext = treffer.length > 0;
    if (!o.erwartetGesperrt && art === 'datei' && a.status === 200) treffer.forEach((t) => belegt.add(t));
    const verboten = (o.verboteneTexte ?? []).some((t) => a.text.includes(norm(t)));
    let bewertung: Pruefzeile['bewertung'];
    if (art === 'geteilt') {
      // Beide Modi: lesbar oder gesperrt ist zulässig; alter Text, Fehler und Anmeldung nicht.
      bewertung = a.login ? 'login' : a.status >= 500 ? 'UNKLAR' : o.erwartetGesperrt && kontrolltext ? 'OFFEN' : a.status === 200 ? 'erreichbar' : 'info';
      if (bewertung === 'login' || bewertung === 'UNKLAR' || bewertung === 'OFFEN') fehlschlaege.push(`${art} ${u}: ${a.status}${kontrolltext ? ' mit Kontrolltext' : ''} (${bewertung})`);
    } else if (o.erwartetGesperrt) {
      // NUR eine 403 ohne Kontrolltext gilt als Sperre – für Dateien wie für Varianten.
      bewertung = a.status === 403 && !kontrolltext ? 'gesperrt' : a.login ? 'login' : a.status === 200 || kontrolltext ? 'OFFEN' : 'UNKLAR';
      if (bewertung !== 'gesperrt') fehlschlaege.push(`${art} ${u}: ${a.status}${kontrolltext ? ' mit Kontrolltext' : ''} (${bewertung})`);
    } else if (art === 'variante' || art === 'genau') {
      // Varianten dürfen fehlen, weiterleiten oder (kodierte Trennzeichen) gesperrt sein. Geteilte Adressen
      // (Feed) können durch die Sperre einer anderen Fassung gesperrt sein. Fehler und Anmeldung nie.
      bewertung = a.login ? 'login' : a.status >= 500 ? 'UNKLAR' : a.status === 200 ? 'erreichbar' : 'info';
      if (bewertung === 'login' || bewertung === 'UNKLAR') fehlschlaege.push(`${art} ${u}: ${a.status} (${bewertung})`);
      if (art === 'genau' && a.status === 403) hinweise.push(`Geteilte Adresse ${u} ist gesperrt (vermutlich durch die Sperre einer anderen Fassung).`);
    } else {
      // Dateien der Fassung müssen vor der Sperre wirklich lesbar sein.
      bewertung = a.login ? 'login' : a.status === 200 ? 'erreichbar' : a.status >= 500 ? 'UNKLAR' : 'FEHLT';
      if (bewertung !== 'erreichbar') fehlschlaege.push(`${art} ${u}: ${a.status} (${bewertung})`);
    }
    if (verboten) fehlschlaege.push(`${art} ${u}: enthält verbotenen (alten) Text`);
    zeilen.push({ url: u, art, status: a.status, quelle: a.quelle, kontrolltext, verboten, bewertung: verboten ? 'OFFEN' : bewertung });
  }
  const mitInhalt = zeilen.filter((z) => z.kontrolltext).length;
  if (!o.erwartetGesperrt) {
    for (const t of kontrolltexte) if (!belegt.has(t)) fehlschlaege.push(`Kontrolltext „${t}“ in keiner lesbaren Datei gefunden`);
  }

  // Vergleichsfassung: muss bei einer gezielten Sperre weiter lesbar sein.
  if (o.vergleich) {
    const v = o.verzeichnis.fassungen.find((x) => x.fassung === o.vergleich!.fassung);
    if (!v) throw new Error(`Vergleichsfassung ${o.vergleich.fassung} nicht im Verzeichnis.`);
    const dateien = o.dateien.filter((d) => v.direkt.some((p) => d.startsWith(p)));
    if (!dateien.length) fehlschlaege.push(`Vergleichsfassung ${o.vergleich.fassung}: keine Dateien in der Dateiliste`);
    let textGefunden = o.vergleich.kontrolltexte.length === 0;
    for (const u of dateien) {
      const a = await abruf(u);
      const mitText = o.vergleich.kontrolltexte.some((t) => a.text.includes(norm(t)));
      textGefunden ||= a.status === 200 && mitText;
      const bewertung = a.status === 200 ? 'erreichbar' : a.login ? 'login' : 'FEHLT';
      if (bewertung !== 'erreichbar') fehlschlaege.push(`Vergleichsfassung ${u}: ${a.status} – muss lesbar bleiben`);
      zeilen.push({ url: u, art: 'vergleich', status: a.status, quelle: a.quelle, kontrolltext: false, verboten: false, bewertung });
    }
    if (!textGefunden) fehlschlaege.push(`Vergleichsfassung ${o.vergleich.fassung}: Kontrolltext nicht gefunden`);
  }

  const vorher: VorherNachweis | undefined = o.erwartetGesperrt ? undefined : {
    format: 'denkgut-a0/pruefung-vorher/v1', basis: o.basis, fassung: o.fassung, zeit: new Date().toISOString(), kontrolltexte,
    lesbar: zeilen.filter((z) => z.art === 'datei' && z.bewertung === 'erreichbar').map((z) => z.url),
    mitKontrolltext: zeilen.filter((z) => z.art === 'datei' && z.kontrolltext).map((z) => z.url),
  };
  const offen = zeilen.filter((z) => o.erwartetGesperrt
    ? z.art !== 'vergleich' && (z.art === 'geteilt' ? ['login', 'UNKLAR', 'OFFEN'].includes(z.bewertung) : z.bewertung !== 'gesperrt')
    : (z.bewertung === 'login' || z.bewertung === 'UNKLAR' || z.bewertung === 'FEHLT' || z.verboten)).length;
  return { zeilen, offen, mitInhalt, bestanden: fehlschlaege.length === 0, fehlschlaege, hinweise, vorher };
}
