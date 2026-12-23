import { rohAbruf, istAnmeldung, randAdresse, randProben, UNBEKANNTE_ADRESSE } from './abruf.ts';
// Prüft von außen, ob eine Sperre wirkt: alle Dateien im Adressbereich der
// Fassung und ihrer Sammlungen, Nebenformen der Adressen, geteilte Ausgaben.
//
// Zwei Schritte: Vor der Sperre („offen“) wird belegt, welche Dateien lesbar sind und
// wo der Kontrolltext steht (Vorher-Nachweis). Nach der Sperre muss jede dieser Dateien
// eine eindeutige 403 liefern. Varianten der Adressen werden getrennt bewertet. Eine
// Vergleichsfassung muss lesbar bleiben. Serverfehler, Weiterleitungen, fehlende Dateien
// und bloße Anmeldung sind nie ein Erfolg.
export type Art = 'datei' | 'variante' | 'genau' | 'geteilt' | 'vergleich' | 'kontrolle';
export interface Pruefzeile { url: string; art: Art; status: number; quelle: string; kontrolltext: boolean; verboten: boolean; /** Pfad unverändert gesendet (nicht vom Client umgeschrieben). */ roh: boolean; /** Antwort trug cf-mitigated (Challenge/Bot-Schutz): nie eine Sperre. */ mitigated: boolean; bewertung: 'gesperrt' | 'OFFEN' | 'UNKLAR' | 'erreichbar' | 'FEHLT' | 'login' | 'info' }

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

/** Vorsilbe einer Variante, die mit großgeschriebenem Host-Header gesendet wird. */
export const HOST_GROSS = '[HOST]';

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
  // Doppelt kodierter Trenner: url_decode() dekodiert nur einmal.
  v.add(pfad.replace(/\/(f\d+\/)$/, '%252F$1'));
  // Host-Header in Großbuchstaben (eigene Zeile, siehe HOST_GROSS)
  v.add(HOST_GROSS + pfad);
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
    const hostGross = u.startsWith(HOST_GROSS);
    const pfad = hostGross ? u.slice(HOST_GROSS.length) : u;
    const r = await rohAbruf(o.basis, pfad, o.headers, hostGross ? new URL(o.basis).host.toUpperCase() : undefined);
    const body = r.body;
    let text = body.toString('utf8');
    if (pfad.includes('_pagefind/') && /\.pf_/.test(pfad)) { try { text = (await import('node:zlib')).gunzipSync(body).toString('utf8'); } catch { /* unkomprimiert */ } }
    if (pfad.split('?')[0].endsWith('.pdf') && r.status === 200) {
      const { pdfText } = await import('./ausgabepruefung.ts');
      const tmp = (await import('node:os')).tmpdir() + `/dg-pruef-${process.pid}-${zeilen.length}.pdf`;
      (await import('node:fs')).writeFileSync(tmp, body);
      // Kein lesbares PDF: Rohtext behalten. Die Antwort ist 200 und zählt damit ohnehin nicht als gesperrt.
      try { text = await pdfText(tmp); } catch { /* unlesbar */ }
    }
    const login = r.status === 401 || istAnmeldung(r.status, r.kopf) || ((r.status === 302 || r.status === 303 || r.status === 307) && /\/login/.test(r.kopf.location ?? ''));
    const mitigated = r.kopf['cf-mitigated'] !== undefined;
    return { status: r.status, text: norm(text), login, mitigated, quelle: r.kopf['x-sim-quelle'] ?? (mitigated ? 'cf-mitigated:' + r.kopf['cf-mitigated'] : '') };
  }

  const k = await abruf(kontrolle);
  if (k.status !== 200) throw new Error(`Positivkontrolle ${kontrolle} liefert ${k.status} statt 200. Anmeldung, Gesamtsperre oder Ausfall? Ohne lesbare Kontrolladresse ist keine Messung eindeutig.`);
  const e = o.verzeichnis.fassungen.find((x) => x.fassung === o.fassung);
  if (!e) throw new Error(`Fassung ${o.fassung} nicht im Verzeichnis.`);
  if (o.vorher && o.vorher.fassung !== o.fassung) throw new Error(`Vorher-Nachweis gilt für ${o.vorher.fassung}, nicht für ${o.fassung}.`);

  const praefixe = [...e.direkt, ...e.abgeleitet.map((a) => a.praefix), ...(e.frueher ?? [])];
  const ziele = new Map<string, Art>();
  for (const d of o.vorher?.lesbar ?? []) ziele.set(d, 'datei');
  // Dateien unter ihrer Randadresse (…/index.html → …/, _headers nie ausgeliefert), siehe abruf.ts.
  const randDateien = [...new Set(o.dateien.map(randAdresse).filter((x): x is string => x !== null))];
  for (const p of praefixe) for (const d of randDateien.filter((x) => x.startsWith(p))) if (!ziele.has(d)) ziele.set(d, 'datei');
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
      // Eine 403 mit cf-mitigated stammt von Challenge oder Bot-Schutz, nicht von der Sperrregel.
      bewertung = a.status === 403 && !kontrolltext && !a.mitigated ? 'gesperrt' : a.login ? 'login' : a.status === 200 || kontrolltext ? 'OFFEN' : 'UNKLAR';
      if (bewertung !== 'gesperrt') fehlschlaege.push(`${art} ${u}: ${a.status}${kontrolltext ? ' mit Kontrolltext' : ''}${a.mitigated ? ' mit cf-mitigated' : ''} (${bewertung})`);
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
    zeilen.push({ url: u, art, status: a.status, quelle: a.quelle, kontrolltext, verboten, roh: true, mitigated: a.mitigated, bewertung: verboten ? 'OFFEN' : bewertung });
  }
  const mitInhalt = zeilen.filter((z) => z.kontrolltext).length;
  if (!o.erwartetGesperrt) {
    for (const t of kontrolltexte) if (!belegt.has(t)) fehlschlaege.push(`Kontrolltext „${t}“ in keiner lesbaren Datei gefunden`);
  }

  // Vergleichsfassung: muss bei einer gezielten Sperre weiter lesbar sein.
  if (o.vergleich) {
    const v = o.verzeichnis.fassungen.find((x) => x.fassung === o.vergleich!.fassung);
    if (!v) throw new Error(`Vergleichsfassung ${o.vergleich.fassung} nicht im Verzeichnis.`);
    const dateien = [...new Set(o.dateien.map(randAdresse).filter((x): x is string => x !== null))].filter((d) => v.direkt.some((p) => d.startsWith(p)));
    if (!dateien.length) fehlschlaege.push(`Vergleichsfassung ${o.vergleich.fassung}: keine Dateien in der Dateiliste`);
    let textGefunden = o.vergleich.kontrolltexte.length === 0;
    for (const u of dateien) {
      const a = await abruf(u);
      const mitText = o.vergleich.kontrolltexte.some((t) => a.text.includes(norm(t)));
      textGefunden ||= a.status === 200 && mitText;
      const bewertung = a.status === 200 ? 'erreichbar' : a.login ? 'login' : 'FEHLT';
      if (bewertung !== 'erreichbar') fehlschlaege.push(`Vergleichsfassung ${u}: ${a.status} – muss lesbar bleiben`);
      zeilen.push({ url: u, art: 'vergleich', status: a.status, quelle: a.quelle, kontrolltext: false, verboten: false, roh: true, mitigated: a.mitigated, bewertung });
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

/**
 * Gesamtsperre von außen prüfen. Die Standdatei ist die einzige Ausnahme der Regel und dient als
 * Positivkontrolle (200, genau ein Digest). Jede andere Randadresse des Dateisatzes, die 404-Probe
 * und einige Nebenformen müssen eine 403 ohne Kontrolltext und ohne cf-mitigated liefern.
 */
export async function pruefeGesamtsperre(o: { basis: string; headers: Record<string, string>; dateien: { pfad: string; sha256: string }[]; kontrolltexte: string[] }): Promise<Ergebnis> {
  const norm = (t: string) => t.replace(/\s+/g, '');
  const k = await rohAbruf(o.basis, '/denkgut-stand.txt', o.headers);
  if (k.status !== 200 || !/^[0-9a-f]{64}\n$/.test(k.body.toString('utf8'))) {
    throw new Error(`Positivkontrolle /denkgut-stand.txt liefert ${k.status}${k.status === 200 ? ' ohne genau einen Digest' : ''} statt 200 mit Digest. Anmeldung, falscher Ausdruck oder Ausfall? Ohne sie ist keine 403 eindeutig.`);
  }
  const ziele = new Map<string, Art>();
  for (const p of randProben(o.dateien)) ziele.set(p.url, 'datei');
  ziele.set(UNBEKANNTE_ADRESSE, 'datei');
  for (const v of ['/DENKGUT-STAND.TXT', '/denkgut-stand.txt/', '/denkgut-stand.txt?x=1', '/%64enkgut-stand.txt', '//denkgut-stand.txt']) ziele.set(v, 'variante');
  // Host-Umgehung: Einige Adressen zusätzlich mit großgeschriebenem Host-Header senden.
  for (const p of ['/', ...randProben(o.dateien).filter((x) => x.status === 200).slice(0, 3).map((x) => x.url)]) ziele.set(HOST_GROSS + p, 'variante');
  if (!ziele.size) throw new Error('Keine Dateien in der Dateiliste; ohne geprüfte Dateien kein Nachweis.');
  const zeilen: Pruefzeile[] = [];
  const fehlschlaege: string[] = [];
  for (const [u, art] of ziele) {
    const gross = u.startsWith(HOST_GROSS);
    const a = await rohAbruf(o.basis, gross ? u.slice(HOST_GROSS.length) : u, o.headers, gross ? new URL(o.basis).host.toUpperCase() : undefined);
    const text = norm(a.body.toString('utf8'));
    const kontrolltext = o.kontrolltexte.some((t) => text.includes(norm(t)));
    const mitigated = a.kopf['cf-mitigated'] !== undefined;
    const login = a.status === 401 || istAnmeldung(a.status, a.kopf);
    // Großschreibung/Nebenformen der Standdatei: 403 oder eine Antwort, die nur den Digest zeigt, ist zulässig.
    const nurDigest = art === 'variante' && a.status === 200 && /^[0-9a-f]{64}\n$/.test(a.body.toString('utf8'));
    const bewertung: Pruefzeile['bewertung'] = (a.status === 403 && !kontrolltext && !mitigated) || nurDigest ? 'gesperrt' : login ? 'login' : a.status === 200 || kontrolltext ? 'OFFEN' : 'UNKLAR';
    if (bewertung !== 'gesperrt') fehlschlaege.push(`${art} ${u}: ${a.status}${kontrolltext ? ' mit Kontrolltext' : ''}${mitigated ? ' mit cf-mitigated' : ''} (${bewertung})`);
    zeilen.push({ url: u, art, status: a.status, quelle: a.kopf['x-sim-quelle'] ?? (mitigated ? 'cf-mitigated' : ''), kontrolltext, verboten: false, roh: true, mitigated, bewertung });
  }
  const offen = zeilen.filter((z) => z.bewertung !== 'gesperrt').length;
  return { zeilen, offen, mitInhalt: zeilen.filter((z) => z.kontrolltext).length, bestanden: fehlschlaege.length === 0, fehlschlaege, hinweise: [] };
}
