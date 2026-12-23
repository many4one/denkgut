// Adressbereiche, Veröffentlichungsplan und Verzeichnis der Abhängigkeiten.
import type { Fassung, Paket, Sammlung, Sammlungsfassung, Sperre, Sperrpfad, Sperrstand, Werk } from './vertrag.ts';
import { aktiveSperren } from './vertrag.ts';
import { bindungsHash, kanonisch, sha256 } from './hash.ts';

export const artikelBasis = (w: Werk) => `/publikationen/${w.slug}/`;
export const fassungsPraefix = (w: Werk, f: Fassung) => `/publikationen/${w.slug}/f${f.nummer}/`;
export const fassungsPdf = (w: Werk, f: Fassung) => `${fassungsPraefix(w, f)}${w.slug}-f${f.nummer}.pdf`;
export const sammlungsBasis = (s: Sammlung) => `/dossiers/${s.slug}/`;
export const sammlungsPraefix = (s: Sammlung, f: Sammlungsfassung) => `/dossiers/${s.slug}/f${f.nummer}/`;
export const sammlungsPdf = (s: Sammlung, f: Sammlungsfassung) => `${sammlungsPraefix(s, f)}${s.slug}-f${f.nummer}.pdf`;

/** Geteilte Ausgaben, die Angaben aus mehreren Fassungen bündeln. */
export type GeteilteArt = 'textauszug' | 'titel-und-link';
export interface GeteilteAusgabe {
  pfad: string;
  art: GeteilteArt;
  beschreibung: string;
}

export interface Verzeichniseintrag {
  fassung: string;
  art: 'artikel' | 'sammlung' | 'entfernt';
  titel: string;
  veroeffentlicht: boolean;
  direkt: string[];
  abgeleitet: { fassung: string; praefix: string }[];
  /** Adressbereiche früherer Aufbauten (Adressbuch), die das aktuelle Paket nicht mehr nennt. */
  frueher: string[];
  geteilt: GeteilteAusgabe[];
  sperrpfade_gezielt: Sperrpfad[];
  sperrpfade_streng: Sperrpfad[];
}

export interface Plan {
  gesamtsperre: boolean;
  gesperrt: Set<string>;
  artikel: { werk: Werk; fassung: Fassung; aktuell: boolean }[];
  sammlungen: { sammlung: Sammlung; fassung: Sammlungsfassung; aktuell: boolean }[];
  /** Je Werk die aktuelle zulässige Fassung. */
  aktuell: Map<string, Fassung>;
  verzeichnis: Verzeichniseintrag[];
  nichtVeroeffentlicht: { fassung: string; grund: string }[];
}

/**
 * Gesperrte Fassungen: genannt in einer aktiven gezielten Sperre ODER deren eigener
 * Adressbereich von den Pfaden einer aktiven Sperre getroffen wird. So wirkt auch eine
 * Regel mit falscher oder veralteter Kennung, deren Ausdruck den Bereich sperrt.
 */
export function gesperrteFassungen(s: Sperrstand, paket?: Paket): Set<string> {
  const aktiv = aktiveSperren(s).filter((x) => x.art === 'gezielt');
  const g = new Set(aktiv.filter((x) => x.fassung).map((x) => x.fassung as string));
  if (paket) {
    const eigene: [string, string][] = [
      ...paket.werke.flatMap((w) => w.fassungen.map((f) => [f.id, fassungsPraefix(w, f)] as [string, string])),
      ...paket.sammlungen.flatMap((sa) => sa.fassungen.map((f) => [f.id, sammlungsPraefix(sa, f)] as [string, string])),
    ];
    for (const [id, praefix] of eigene) if (aktiv.some((x) => x.pfade.some((sp) => pfadTrifft(praefix, sp)))) g.add(id);
  }
  return g;
}

// ---- Adressbuch: alle jemals vergebenen Adressbereiche je Fassung ----
// Ein Rückrollen kann eine alte Bereitstellung mit früheren Adressen (anderer
// Slug, entferntes Dossier) wieder ausliefern. Deshalb führt das Adressbuch jede
// Adresse, die ein Aufbau je vergeben hat, und das Verzeichnis sperrt sie mit.
export const ADRESSBUCHFORMAT = 'denkgut-a0/adressbuch/v1';
export interface Adressbuch {
  format: typeof ADRESSBUCHFORMAT;
  hinweis?: string;
  fassungen: Record<string, string[]>;
  /**
   * Inhalts-Fingerabdruck je Fassung. Eine einmal vergebene Fassung ist unveränderlich:
   * Unter ihrer Adresse darf nie ein anderer Text erscheinen. Eine bereinigte Fassung
   * braucht eine neue Kennung und damit eine eigene Adresse.
   */
  inhalte?: Record<string, string>;
  /** Eigener Adressbereich → Fassung. Ein Bereich gehört für immer genau einer Fassung. */
  eigentuemer?: Record<string, string>;
}

/** Eigene Adressbereiche (ohne geteilte Sammlungsbereiche) je Fassung. */
export function eigeneAdressen(paket: Paket): Map<string, string> {
  const m = new Map<string, string>();
  for (const w of paket.werke) for (const f of w.fassungen) m.set(fassungsPraefix(w, f), f.id);
  for (const s of paket.sammlungen) for (const sf of s.fassungen) m.set(sammlungsPraefix(s, sf), sf.id);
  return m;
}

/** Fingerabdruck des Inhalts aller Fassungen im Paket (Werkfassungen mit aufgelösten Belegen, Sammlungsfassungen). */
export function paketInhalte(paket: Paket): Map<string, string> {
  const m = new Map<string, string>();
  // Werkangaben, die auf der Seite erscheinen (Reihe, Typ), gehören dazu; der Slug bestimmt nur die Adresse.
  for (const w of paket.werke) for (const f of w.fassungen) m.set(f.id, sha256(kanonisch({ werk: { ...w, fassungen: undefined, slug: undefined }, bindung: bindungsHash(paket, f) })));
  for (const s of paket.sammlungen) for (const sf of s.fassungen) m.set(sf.id, sha256(kanonisch({ sammlung: { ...s, fassungen: undefined, slug: undefined }, fassung: sf }))); // Slug bestimmt nur die Adresse
  return m;
}

export function leeresAdressbuch(): Adressbuch {
  return { format: ADRESSBUCHFORMAT, fassungen: {} };
}

/** Alle Adressbereiche, die das Paket einer Fassung zuordnet (direkt und über Sammlungen). */
export function paketAdressen(paket: Paket): Map<string, string[]> {
  const m = new Map<string, Set<string>>();
  const add = (f: string, p: string) => (m.get(f) ?? m.set(f, new Set()).get(f)!).add(p);
  for (const w of paket.werke) for (const f of w.fassungen) add(f.id, fassungsPraefix(w, f));
  for (const s of paket.sammlungen) {
    for (const sf of s.fassungen) {
      add(sf.id, sammlungsPraefix(s, sf));
      for (const t of sf.teile) add(t.fassung, sammlungsPraefix(s, sf));
    }
  }
  return new Map([...m].map(([k, v]) => [k, [...v].sort()]));
}

/** Ergänzt das Adressbuch um die Adressen des Pakets; liefert die neuen Einträge. */
export function adressbuchErgaenzen(buch: Adressbuch, paket: Paket): { buch: Adressbuch; neu: string[]; veraendert: string[] } {
  const fassungen: Record<string, string[]> = Object.fromEntries(Object.entries(buch.fassungen).map(([k, v]) => [k, [...v]]));
  const inhalte: Record<string, string> = { ...(buch.inhalte ?? {}) };
  const neu: string[] = [];
  const veraendert: string[] = [];
  for (const [f, praefixe] of paketAdressen(paket)) {
    const alt = new Set(fassungen[f] ?? []);
    for (const p of praefixe) if (!alt.has(p)) { alt.add(p); neu.push(`${f} → ${p}`); }
    fassungen[f] = [...alt].sort();
  }
  for (const [f, h] of paketInhalte(paket)) {
    if (!inhalte[f]) { inhalte[f] = h; neu.push(`${f} → Inhalt ${h.slice(0, 12)}…`); }
    else if (inhalte[f] !== h) veraendert.push(f);
  }
  // Eine Adresse gehört genau einer Fassung: Eine neue Kennung unter einer vergebenen Adresse wäre
  // ein anderer Text unter derselben Adresse.
  const eigentuemer: Record<string, string> = { ...(buch.eigentuemer ?? {}) };
  for (const [p, f] of eigeneAdressen(paket)) {
    if (!eigentuemer[p]) eigentuemer[p] = f;
    else if (eigentuemer[p] !== f) veraendert.push(`${f} (Adresse ${p} gehört bereits ${eigentuemer[p]})`);
  }
  const sortiert = Object.fromEntries(Object.keys(fassungen).sort().map((k) => [k, fassungen[k]]));
  const inhalteSortiert = Object.fromEntries(Object.keys(inhalte).sort().map((k) => [k, inhalte[k]]));
  const eigentuemerSortiert = Object.fromEntries(Object.keys(eigentuemer).sort().map((k) => [k, eigentuemer[k]]));
  return { buch: { ...buch, format: ADRESSBUCHFORMAT, fassungen: sortiert, inhalte: inhalteSortiert, eigentuemer: eigentuemerSortiert }, neu, veraendert };
}

export function pruefeAdressbuch(x: unknown): Adressbuch {
  const b = x as Adressbuch;
  if (!b || b.format !== ADRESSBUCHFORMAT || typeof b.fassungen !== 'object') throw new Error(`Adressbuch hat nicht das Format ${ADRESSBUCHFORMAT}.`);
  for (const [f, l] of Object.entries(b.fassungen)) {
    if (!Array.isArray(l) || l.some((p) => typeof p !== 'string' || !/^\/[a-z0-9\-/]+\/$/.test(p))) throw new Error(`Adressbuch: ungültige Einträge für ${f}.`);
  }
  for (const [p, f] of Object.entries(b.eigentuemer ?? {})) {
    if (typeof f !== 'string' || !/^\/[a-z0-9\-/]+\/$/.test(p)) throw new Error(`Adressbuch: ungültiger Eigentümer-Eintrag ${p}.`);
  }
  for (const [f, h] of Object.entries(b.inhalte ?? {})) {
    if (typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h)) throw new Error(`Adressbuch: ungültiger Inhalts-Fingerabdruck für ${f}.`);
  }
  return b;
}

export function erstellePlan(paket: Paket, sperrstand: Sperrstand, adressbuch: Adressbuch = leeresAdressbuch()): Plan {
  const gesperrt = gesperrteFassungen(sperrstand, paket);
  const gesamtsperre = aktiveSperren(sperrstand).some((x) => x.art === 'gesamt');
  const nichtVeroeffentlicht: Plan['nichtVeroeffentlicht'] = [];

  const artikel: Plan['artikel'] = [];
  const aktuell = new Map<string, Fassung>();
  for (const w of paket.werke) {
    const frei = w.fassungen.filter((f) => {
      if (gesperrt.has(f.id)) {
        nichtVeroeffentlicht.push({ fassung: f.id, grund: 'externe Sperre aktiv' });
        return false;
      }
      return true;
    });
    const neueste = [...frei].sort((a, b) => b.nummer - a.nummer)[0];
    if (neueste) aktuell.set(w.id, neueste);
    for (const f of frei) artikel.push({ werk: w, fassung: f, aktuell: f === neueste });
  }

  const sammlungen: Plan['sammlungen'] = [];
  for (const s of paket.sammlungen) {
    const frei = s.fassungen.filter((sf) => {
      const t = sf.teile.find((t) => gesperrt.has(t.fassung));
      if (t) {
        nichtVeroeffentlicht.push({ fassung: sf.id, grund: `enthält gesperrte Fassung ${t.fassung}; kein stiller Austausch` });
        return false;
      }
      if (gesperrt.has(sf.id)) {
        nichtVeroeffentlicht.push({ fassung: sf.id, grund: 'externe Sperre aktiv' });
        return false;
      }
      return true;
    });
    const neueste = [...frei].sort((a, b) => b.nummer - a.nummer)[0];
    for (const sf of frei) sammlungen.push({ sammlung: s, fassung: sf, aktuell: sf === neueste });
  }

  return {
    gesamtsperre,
    gesperrt,
    artikel,
    sammlungen,
    aktuell,
    verzeichnis: erstelleVerzeichnis(paket, gesperrt, artikel, sammlungen, adressbuch),
    nichtVeroeffentlicht,
  };
}

function erstelleVerzeichnis(
  paket: Paket,
  gesperrt: Set<string>,
  artikel: Plan['artikel'],
  sammlungen: Plan['sammlungen'],
  adressbuch: Adressbuch,
): Verzeichniseintrag[] {
  const veroeff = new Set([...artikel.map((a) => a.fassung.id), ...sammlungen.map((s) => s.fassung.id)]);
  const eintraege: Verzeichniseintrag[] = [];
  const allgemeinGeteilt = (titelBasis: string): GeteilteAusgabe[] => [
    { pfad: '/feed.xml', art: 'textauszug', beschreibung: 'RSS-Eintrag mit Titel, Link und Kurzfassung' },
    { pfad: '/', art: 'titel-und-link', beschreibung: 'Startseite: Titel und Link' },
    { pfad: '/publikationen/', art: 'titel-und-link', beschreibung: 'Publikationsliste: Titel und Link' },
    { pfad: '/dossiers/', art: 'titel-und-link', beschreibung: 'Dossierliste: Titel und Link' },
    { pfad: titelBasis, art: 'titel-und-link', beschreibung: 'Allgemeine Adresse: Titel und Verweis auf die aktuelle Fassung' },
  ];

  for (const w of paket.werke) {
    for (const f of w.fassungen) {
      const abgeleitet: Verzeichniseintrag['abgeleitet'] = [];
      for (const s of paket.sammlungen) {
        for (const sf of s.fassungen) {
          if (sf.teile.some((t) => t.fassung === f.id)) abgeleitet.push({ fassung: sf.id, praefix: sammlungsPraefix(s, sf) });
        }
      }
      const direkt = [fassungsPraefix(w, f)];
      const geteilt = allgemeinGeteilt(artikelBasis(w));
      const frueher = frueherFuer(f.id, [...direkt, ...abgeleitet.map((a) => a.praefix)]);
      const gezielt: Sperrpfad[] = [
        ...direkt.map((p) => ({ praefix: p })),
        ...abgeleitet.map((a) => ({ praefix: a.praefix })),
        ...frueher.map((p) => ({ praefix: p })),
        ...geteilt.filter((g) => g.art === 'textauszug').map((g) => ({ genau: g.pfad })),
      ];
      const streng: Sperrpfad[] = [...gezielt, ...geteilt.filter((g) => g.art === 'titel-und-link').map((g) => ({ genau: g.pfad }))];
      eintraege.push({
        fassung: f.id,
        art: 'artikel',
        titel: `${f.titel} (Fassung ${f.nummer})`,
        veroeffentlicht: veroeff.has(f.id) && !gesperrt.has(f.id),
        direkt,
        abgeleitet,
        frueher,
        geteilt,
        sperrpfade_gezielt: gezielt,
        sperrpfade_streng: streng,
      });
    }
  }
  for (const s of paket.sammlungen) {
    for (const sf of s.fassungen) {
      const direkt = [sammlungsPraefix(s, sf)];
      const geteilt = allgemeinGeteilt(sammlungsBasis(s));
      const frueher = frueherFuer(sf.id, direkt);
      const gezielt: Sperrpfad[] = [...direkt.map((p) => ({ praefix: p })), ...frueher.map((p) => ({ praefix: p })), { genau: '/feed.xml' }];
      eintraege.push({
        fassung: sf.id,
        art: 'sammlung',
        titel: `${sf.titel} (Fassung ${sf.nummer})`,
        veroeffentlicht: veroeff.has(sf.id),
        direkt,
        abgeleitet: [],
        frueher,
        geteilt,
        sperrpfade_gezielt: gezielt,
        sperrpfade_streng: [...gezielt, ...geteilt.filter((g) => g.art === 'titel-und-link').map((g) => ({ genau: g.pfad }))],
      });
    }
  }
  // Fassungen, die nur noch im Adressbuch stehen (aus dem Paket entfernt)
  const bekannt = new Set(eintraege.map((e) => e.fassung));
  for (const [id, praefixe] of Object.entries(adressbuch.fassungen)) {
    if (bekannt.has(id)) continue;
    const gezielt: Sperrpfad[] = [...praefixe.map((p) => ({ praefix: p })), { genau: '/feed.xml' }];
    eintraege.push({
      fassung: id, art: 'entfernt', titel: `${id} (nicht mehr im Paket, frühere Adressen)`, veroeffentlicht: false,
      direkt: [], abgeleitet: [], frueher: praefixe, geteilt: [], sperrpfade_gezielt: gezielt, sperrpfade_streng: gezielt,
    });
  }
  return eintraege;

  function frueherFuer(id: string, aktuell: string[]): string[] {
    return (adressbuch.fassungen[id] ?? []).filter((p) => !aktuell.includes(p));
  }
}

// ---- Pfadvergleich: Simulation wertet dieselbe Semantik aus wie der Cloudflare-Ausdruck ----
//
// Zwei Stufen, beide hier nachgebildet:
// 1. Zonen-Normalisierung von Cloudflare („Normalize incoming URLs“, Typ
//    „Cloudflare“; Standard einer Zone ist laut Doku „RFC-3986“, ohne Rückstrich und
//    doppelte Schrägstriche – im Versuch messen): Rückstriche → Schrägstrich, doppelte
//    Schrägstriche zusammenfassen, Punktsegmente auflösen, nur „unreservierte“
//    Zeichen (A–Z a–z 0–9 - . _ ~) dekodieren, übrige Kodierungen groß schreiben.
//    ANNAHME, beim Anbieter zu bestätigen (extern offen).
// 2. Regelausdruck: lower(url_decode(http.request.uri.path)) mit starts_with/eq,
//    dazu ein Schutz gegen kodierte Trennzeichen (%2F, %5C, %2E, doppelt kodiert %25…), die erst durch
//    url_decode entstehen und sonst an der Präfixprüfung vorbeiführen könnten.

const UNRESERVIERT = /^[A-Za-z0-9\-._~]$/;

/** Zonen-Normalisierung des Pfads (ohne Abfrage), wie oben beschrieben. */
export function zonenNormalisierung(roh: string): string {
  let p = roh.split('?')[0].split('#')[0];
  p = p.replace(/%([0-9a-fA-F]{2})/g, (_m, h: string) => {
    const z = String.fromCharCode(parseInt(h, 16));
    return UNRESERVIERT.test(z) ? z : '%' + h.toUpperCase();
  });
  p = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  if (!p.startsWith('/')) p = '/' + p;
  const teile: string[] = [];
  const segmente = p.split('/').slice(1);
  segmente.forEach((t, i) => {
    const letztes = i === segmente.length - 1;
    if (t === '.') { if (letztes) teile.push(''); return; }
    if (t === '..') { teile.pop(); if (letztes) teile.push(''); return; }
    teile.push(t);
  });
  return '/' + teile.join('/');
}

/** url_decode() von Cloudflare: einmaliges Dekodieren aller %XX-Folgen. */
export function urlDecodeEinmal(p: string): string {
  return p.replace(/(%[0-9a-fA-F]{2})+/g, (m) => {
    try { return decodeURIComponent(m); } catch { return m; }
  });
}

/** Wert, den der Regelausdruck vergleicht: lower(url_decode(<normalisierter Pfad>)). */
export function normalisierePfad(roh: string): string {
  return urlDecodeEinmal(zonenNormalisierung(roh)).toLowerCase();
}

/** Kodierte Trennzeichen im (normalisierten, noch kodierten) Pfad. */
// %25: doppelt kodierte Zeichen (z. B. %252F), die ein weiteres Dekodieren zu Trennern machen könnte.
export const KODIERTE_TRENNER = ['%2f', '%5c', '%2e', '%25'];
export function hatKodierteTrenner(roh: string): boolean {
  const n = zonenNormalisierung(roh).toLowerCase();
  return KODIERTE_TRENNER.some((k) => n.includes(k));
}

export function pfadTrifft(pfad: string, sp: Sperrpfad): boolean {
  const n = normalisierePfad(pfad);
  if ('praefix' in sp) {
    const p = sp.praefix.toLowerCase();
    return n.startsWith(p) || n === p.replace(/\/$/, '');
  }
  return genauVarianten(sp.genau).includes(n);
}

function genauVarianten(genau: string): string[] {
  const g = genau.toLowerCase();
  const v = new Set([g, g.replace(/\/$/, '') || '/', g.endsWith('/') ? g : g + '/']);
  if (g.endsWith('/')) v.add(g + 'index.html');
  return [...v];
}

export function anfrageGesperrt(pfad: string, sperren: Sperre[]): Sperre | null {
  for (const s of sperren) {
    if (s.aufgehoben) continue;
    if (s.art === 'gesamt') {
      if (zonenNormalisierung(pfad) === STANDPFAD) continue;
      return s;
    }
    if (s.pfade.some((sp) => pfadTrifft(pfad, sp))) return s;
    if (s.pfade.length && hatKodierteTrenner(pfad)) return s;
  }
  return null;
}

/** Standdatei (nur Digest) bleibt auch unter Gesamtsperre lesbar, damit ein Upload klärbar ist. */
export const STANDPFAD = '/denkgut-stand.txt';

/** Cloudflare-Regelausdruck (Rules language) für eine Liste von Sperrpfaden. */
export function cloudflareAusdruck(host: string, pfade: Sperrpfad[]): string {
  const p = 'lower(url_decode(http.request.uri.path))';
  const teile = pfade.map((sp) => {
    if ('praefix' in sp) {
      const x = sp.praefix.toLowerCase();
      return `starts_with(${p}, "${x}") or ${p} eq "${x.replace(/\/$/, '')}"`;
    }
    return genauVarianten(sp.genau).map((v) => `${p} eq "${v}"`).join(' or ');
  });
  const trenner = KODIERTE_TRENNER.map((k) => `lower(http.request.uri.path) contains "${k}"`).join(' or ');
  return `(http.host eq "${host}" and (${teile.join(' or ')} or ${trenner}))`;
}

export function cloudflareGesamtAusdruck(host: string): string {
  // Ausnahme nur für genau diese Schreibweise (nach Zonen-Normalisierung, ohne lower/url_decode):
  // Die Auslieferung unterscheidet Groß- und Kleinschreibung; jede andere Form träfe sonst die 404-Seite.
  // Geklammert, weil der Vorrang von „not“ gegenüber „eq“ in der Doku nicht belegt ist.
  return `(http.host eq "${host}" and not (http.request.uri.path eq "${STANDPFAD}"))`;
}

/**
 * Prüft aus Cloudflare gelesene gezielte Sperren gegen das Verzeichnis: bekannte Fassung,
 * richtiger Host, und der Ausdruck deckt jeden Sperrpfad der Fassung ab. Sonst würde der Aufbau
 * eine Sperre als wirksam führen, die am Rand (teilweise) nicht greift.
 */
export function pruefeRegelAbdeckung(s: Sperrstand, verzeichnis: Pick<Verzeichniseintrag, 'fassung' | 'sperrpfade_gezielt'>[], host: string): string[] {
  const probleme: string[] = [];
  const deckt = (sp: Sperrpfad, req: Sperrpfad) =>
    'praefix' in req
      ? 'praefix' in sp && req.praefix.startsWith(sp.praefix)
      : ('genau' in sp && sp.genau === req.genau) || ('praefix' in sp && req.genau.startsWith(sp.praefix));
  for (const x of aktiveSperren(s)) {
    if (x.art !== 'gezielt' || x.hosts === undefined) continue;
    const e = verzeichnis.find((v) => v.fassung === x.fassung);
    if (!e) { probleme.push(`Regel ${x.id}: Fassung „${x.fassung}“ steht weder im Paket noch im Adressbuch (Tippfehler in der Beschreibung?).`); continue; }
    if (x.hosts.length && !x.hosts.includes(host.toLowerCase())) probleme.push(`Regel ${x.id}: Ausdruck nennt Host ${x.hosts.join(', ')}, gebaut wird für ${host}.`);
    const fehlt = e.sperrpfade_gezielt.filter((req) => !x.pfade.some((sp) => deckt(sp, req)));
    if (fehlt.length) probleme.push(`Regel ${x.id} (${x.fassung}): Ausdruck deckt nicht ab: ${fehlt.map((f) => ('praefix' in f ? f.praefix : f.genau)).join(', ')}.`);
  }
  return probleme;
}
