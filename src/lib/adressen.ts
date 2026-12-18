// Adressbereiche, Veröffentlichungsplan und Verzeichnis der Abhängigkeiten.
import type { Fassung, Paket, Sammlung, Sammlungsfassung, Sperre, Sperrpfad, Sperrstand, Werk } from './vertrag.ts';
import { aktiveSperren } from './vertrag.ts';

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
  art: 'artikel' | 'sammlung';
  titel: string;
  veroeffentlicht: boolean;
  direkt: string[];
  abgeleitet: { fassung: string; praefix: string }[];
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

export function gesperrteFassungen(s: Sperrstand): Set<string> {
  return new Set(aktiveSperren(s).filter((x) => x.art === 'gezielt' && x.fassung).map((x) => x.fassung as string));
}

export function erstellePlan(paket: Paket, sperrstand: Sperrstand): Plan {
  const gesperrt = gesperrteFassungen(sperrstand);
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
      if (gesperrt.has(sf.id)) {
        nichtVeroeffentlicht.push({ fassung: sf.id, grund: 'externe Sperre aktiv' });
        return false;
      }
      const t = sf.teile.find((t) => gesperrt.has(t.fassung));
      if (t) {
        nichtVeroeffentlicht.push({ fassung: sf.id, grund: `enthält gesperrte Fassung ${t.fassung}; kein stiller Austausch` });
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
    verzeichnis: erstelleVerzeichnis(paket, gesperrt, artikel, sammlungen),
    nichtVeroeffentlicht,
  };
}

function erstelleVerzeichnis(
  paket: Paket,
  gesperrt: Set<string>,
  artikel: Plan['artikel'],
  sammlungen: Plan['sammlungen'],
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
      const gezielt: Sperrpfad[] = [
        ...direkt.map((p) => ({ praefix: p })),
        ...abgeleitet.map((a) => ({ praefix: a.praefix })),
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
      const gezielt: Sperrpfad[] = [...direkt.map((p) => ({ praefix: p })), { genau: '/feed.xml' }];
      eintraege.push({
        fassung: sf.id,
        art: 'sammlung',
        titel: `${sf.titel} (Fassung ${sf.nummer})`,
        veroeffentlicht: veroeff.has(sf.id),
        direkt,
        abgeleitet: [],
        geteilt,
        sperrpfade_gezielt: gezielt,
        sperrpfade_streng: [...gezielt, ...geteilt.filter((g) => g.art === 'titel-und-link').map((g) => ({ genau: g.pfad }))],
      });
    }
  }
  return eintraege;
}

// ---- Pfadvergleich: identische Logik für Simulation und Cloudflare-Ausdruck ----

/**
 * Normalisiert einen angefragten Pfad wie die Sperrprüfung am Rand:
 * Prozentkodierung auflösen, doppelte Schrägstriche zusammenfassen,
 * Punktsegmente auflösen, Kleinschreibung.
 */
export function normalisierePfad(roh: string): string {
  let p = roh.split('?')[0].split('#')[0];
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch {
      break;
    }
  }
  p = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  const teile: string[] = [];
  for (const t of p.split('/')) {
    if (t === '.' || t === '') continue;
    if (t === '..') teile.pop();
    else teile.push(t);
  }
  const endetMitSchraegstrich = p.endsWith('/') || p.endsWith('/.') || p.endsWith('/..');
  let n = '/' + teile.join('/');
  if (endetMitSchraegstrich && n !== '/') n += '/';
  return n.toLowerCase();
}

export function pfadTrifft(pfad: string, sp: Sperrpfad): boolean {
  const n = normalisierePfad(pfad);
  if ('praefix' in sp) {
    const p = sp.praefix.toLowerCase();
    return n.startsWith(p) || n === p.replace(/\/$/, '');
  }
  const g = sp.genau.toLowerCase();
  return n === g || n === g.replace(/\/$/, '') || n === (g.endsWith('/') ? g : g + '/') || (g.endsWith('/') && n === g + 'index.html');
}

export function anfrageGesperrt(pfad: string, sperren: Sperre[]): Sperre | null {
  for (const s of sperren) {
    if (s.aufgehoben) continue;
    if (s.art === 'gesamt') return s;
    if (s.pfade.some((sp) => pfadTrifft(pfad, sp))) return s;
  }
  return null;
}

/** Cloudflare-Regelausdruck (Rules language) für eine Liste von Sperrpfaden. */
export function cloudflareAusdruck(host: string, pfade: Sperrpfad[]): string {
  const p = 'lower(url_decode(http.request.uri.path))';
  const teile = pfade.map((sp) => {
    if ('praefix' in sp) {
      const x = sp.praefix.toLowerCase();
      return `starts_with(${p}, "${x}") or ${p} eq "${x.replace(/\/$/, '')}"`;
    }
    const g = sp.genau.toLowerCase();
    const varianten = new Set([g, g.replace(/\/$/, '') || '/', g.endsWith('/') ? g : g + '/']);
    if (g.endsWith('/')) varianten.add(g + 'index.html');
    return [...varianten].map((v) => `${p} eq "${v}"`).join(' or ');
  });
  return `(http.host eq "${host}" and (${teile.join(' or ')}))`;
}

export function cloudflareGesamtAusdruck(host: string): string {
  return `(http.host eq "${host}")`;
}
