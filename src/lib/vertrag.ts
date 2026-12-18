// Datenvertrag für Denkgut A0.
// Ein Beispielpaket in diesem Format ersetzt im Versuch das spätere F0-Paket aus
// Open Intelligence. Es enthält ausschließlich erfundene Inhalte.

export const PAKETFORMAT = 'denkgut-a0/beispielpaket/v1';
export const SPERRFORMAT = 'denkgut-a0/sperrstand/v1';

/** Alle Ausgabearten, für die Rechte und Freigaben getrennt geprüft werden. */
export const AUSGABEN = ['html', 'pdf', 'uebernahme', 'feed', 'suche'] as const;
export type Ausgabe = (typeof AUSGABEN)[number];

export const AUSGABE_NAMEN: Record<Ausgabe, string> = {
  html: 'Website',
  pdf: 'PDF',
  uebernahme: 'Übernahme',
  feed: 'RSS-Feed',
  suche: 'Suchindex und Suchauszug',
};

// Drei getrennte Prüffragen je belegter Aussage (Konzept Kapitel 07).
export const ZITAT_WERTE = ['geprueft', 'nicht-verifiziert', 'nicht-anwendbar'] as const;
export const STUETZUNG_WERTE = ['gestuetzt', 'unklar', 'widersprochen', 'nicht-beurteilt'] as const;
export const BESTAETIGUNG_WERTE = ['bestaetigt', 'keine-gefunden', 'nicht-untersucht'] as const;
export type Zitatpruefung = (typeof ZITAT_WERTE)[number];
export type Stuetzung = (typeof STUETZUNG_WERTE)[number];
export type Bestaetigung = (typeof BESTAETIGUNG_WERTE)[number];

export const ZITAT_TEXT: Record<Zitatpruefung, string> = {
  geprueft: 'Zitat geprüft',
  'nicht-verifiziert': 'Zitat nicht verifiziert',
  'nicht-anwendbar': 'Zitatprüfung nicht anwendbar',
};
export const STUETZUNG_TEXT: Record<Stuetzung, string> = {
  gestuetzt: 'Stützung: gestützt',
  unklar: 'Stützung: unklar',
  widersprochen: 'Stützung: widersprochen',
  'nicht-beurteilt': 'Stützung nicht beurteilt',
};
export const BESTAETIGUNG_TEXT: Record<Bestaetigung, string> = {
  bestaetigt: 'Unabhängige Bestätigung: bestätigt',
  'keine-gefunden': 'Unabhängige Bestätigung: nach Prüfung keine gefunden',
  'nicht-untersucht': 'Unabhängige Bestätigung nicht untersucht',
};

export const RECHTE_WERTE = ['erlaubt', 'nicht-erlaubt', 'ungeklaert'] as const;
export type Recht = (typeof RECHTE_WERTE)[number];

export interface Pruefstand {
  zitat: Zitatpruefung;
  stuetzung: Stuetzung;
  bestaetigung: Bestaetigung;
  /** Pflicht bei „keine-gefunden“: Wann und in welchem Umfang wurde gesucht? */
  bestaetigung_pruefung?: { datum: string; umfang: string };
}

export interface Beleg {
  id: string;
  /** Die belegte Aussage in eigenen Worten. */
  aussage: string;
  fundstelle: { quelle: string; stelle: string };
  pruefung: Pruefstand;
}

export type Segment = { text: string } | { beleg: string };

export interface Absatz {
  id: string;
  segmente: Segment[];
}

export interface Element {
  id: string;
  typ: 'abbildung';
  datei: string;
  alt: string;
  /** Kurze Bezeichnung für Rechteausnahmen; nicht die Bildunterschrift. */
  bezeichnung: string;
  beschriftung: string;
  /** Erlaubte Nutzung je Ausgabe. */
  rechte: Record<Ausgabe, Recht>;
  /** Wie die Auslassung in Ausgaben ohne Recht dargestellt wird. */
  auslassung: { hinweis: string; sinn_erhalten: boolean };
  rechtehinweis: string;
}

export type Block = { absatz: Absatz } | { element: string };

export interface Abschnitt {
  id: string;
  ueberschrift: string;
  bloecke: Block[];
}

export interface Fassung {
  id: string;
  nummer: number;
  datum: string;
  titel: string;
  untertitel: string;
  /** Redaktionelle Kurzfassung für Feed und Übersichten. */
  kurzfassung: string;
  urheber: string[];
  lizenz: 'CC-BY-4.0';
  finanzierung: string;
  methode: string;
  grenzen: string;
  ki_einsatz: string;
  aenderung?: { gegenueber: string; erlaeuterung: string };
  ausgaben: Ausgabe[];
  abschnitte: Abschnitt[];
  belege: Beleg[];
  elemente: Element[];
}

export interface Werk {
  id: string;
  slug: string;
  typ: 'artikel';
  reihe: 'kompakt' | 'analyse';
  fassungen: Fassung[];
}

export interface Sammlungsteil {
  werk: string;
  fassung: string;
  /** SHA-256 der kanonischen Fassung zum Zeitpunkt der Bindung. */
  sha256: string;
}

export interface Sammlungsfassung {
  id: string;
  nummer: number;
  datum: string;
  titel: string;
  untertitel: string;
  kurzfassung: string;
  urheber: string[];
  lizenz: 'CC-BY-4.0';
  finanzierung: string;
  einleitung: Absatz[];
  teile: Sammlungsteil[];
  ausgaben: Ausgabe[];
}

export interface Sammlung {
  id: string;
  slug: string;
  reihe: 'dossier';
  fassungen: Sammlungsfassung[];
}

export interface Fundstelle {
  id: string;
  seite: number;
  abschnitt: string;
  wortlaut: string;
  kontext: string;
}

export interface Quelle {
  id: string;
  titel: string;
  herausgeber: string;
  datum: string;
  dokumentnummer: string;
  art: string;
  datei: string;
  fundstellen: Fundstelle[];
}

export interface Datei {
  pfad: string;
  sha256: string;
  bytes: number;
}

export interface Paket {
  format: string;
  fiktiv: boolean;
  verlag: string;
  erstellt: string;
  quellen: Quelle[];
  werke: Werk[];
  sammlungen: Sammlung[];
  dateien: Datei[];
}

// ---- Sperrstand ------------------------------------------------------------

export type Sperrpfad = { praefix: string } | { genau: string };

export interface Sperre {
  id: string;
  art: 'gezielt' | 'gesamt';
  /** Betroffene Fassung (bei gezielter Sperre). */
  fassung?: string;
  pfade: Sperrpfad[];
  /** Hosts, die der Regelausdruck nennt (nur bei aus Cloudflare gelesenen Sperren). */
  hosts?: string[];
  seit: string;
  grund: string;
  aufgehoben?: { am: string; freigabe: string };
}

export interface Sperrstand {
  format: string;
  sperren: Sperre[];
}

export function aktiveSperren(s: Sperrstand): Sperre[] {
  return s.sperren.filter((x) => !x.aufgehoben);
}
