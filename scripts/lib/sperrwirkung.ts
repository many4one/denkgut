// Prüft von außen, ob eine Sperre wirkt: alle Dateien im Adressbereich der
// Fassung und ihrer Sammlungen, Nebenformen der Adressen, geteilte Ausgaben.
// Eine Antwort ohne Inhalt (Anmeldung) zählt nicht als Sperrnachweis.
export interface Pruefzeile { url: string; status: number; quelle: string; kontrolltext: boolean; bewertung: 'gesperrt' | 'OFFEN' | 'UNKLAR' | 'erreichbar' | 'login' | 'info' }

interface Verzeichnis { fassungen: { fassung: string; direkt: string[]; abgeleitet: { praefix: string }[]; frueher?: string[]; geteilt: { pfad: string; art: string }[]; sperrpfade_gezielt: ({ praefix: string } | { genau: string })[] }[] }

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
}): Promise<{ zeilen: Pruefzeile[]; offen: number; mitInhalt: number }> {
  const kontrolle = o.positivkontrolle ?? '/ueber/';
  const k = await fetch(o.basis + kontrolle, { headers: o.headers, redirect: 'manual' });
  await k.arrayBuffer();
  if (k.status !== 200) throw new Error(`Positivkontrolle ${kontrolle} liefert ${k.status} statt 200. Anmeldung oder Gesamtsperre? Eine 403 wäre hier kein Nachweis einer gezielten Sperre.`);
  const e = o.verzeichnis.fassungen.find((x) => x.fassung === o.fassung);
  if (!e) throw new Error(`Fassung ${o.fassung} nicht im Verzeichnis.`);
  const praefixe = [...e.direkt, ...e.abgeleitet.map((a) => a.praefix), ...(e.frueher ?? [])];
  const urls = new Set<string>();
  for (const p of praefixe) {
    for (const d of o.dateien.filter((x) => x.startsWith(p))) urls.add(d);
    for (const v of varianten(p)) urls.add(v);
  }
  for (const sp of e.sperrpfade_gezielt) if ('genau' in sp) urls.add(sp.genau);
  if (o.erwartetGesperrt && urls.size === 0) throw new Error(`Für ${o.fassung} wurden keine Adressen gefunden; ohne geprüfte Adressen kein Sperrnachweis.`);
  const zeilen: Pruefzeile[] = [];
  for (const u of urls) {
    const r = await fetch(o.basis + u, { headers: o.headers, redirect: 'manual' });
    const body = Buffer.from(await r.arrayBuffer());
    let text = body.toString('utf8');
    if (u.includes('_pagefind/') && /\.pf_/.test(u)) { try { text = (await import('node:zlib')).gunzipSync(body).toString('utf8'); } catch { /* unkomprimiert */ } }
    if (u.endsWith('.pdf') && r.status === 200) {
      const { pdfText } = await import('./ausgabepruefung.ts');
      const tmp = (await import('node:os')).tmpdir() + `/dg-pruef-${zeilen.length}.pdf`;
      (await import('node:fs')).writeFileSync(tmp, body);
      // Kein lesbares PDF: Rohtext behalten. Die Antwort ist 200 und zählt damit ohnehin als offen.
      try { text = await pdfText(tmp); } catch { /* unlesbar */ }
    }
    const norm = text.replace(/\s+/g, '');
    const kontrolltext = o.kontrolltexte.some((k) => norm.includes(k.replace(/\s+/g, '')));
    const quelle = r.headers.get('x-sim-quelle') ?? r.headers.get('cf-mitigated') ?? '';
    // Erwartet gesperrt: NUR eine 403 gilt als Sperre. Alles andere (Serverfehler, 404,
    // Weiterleitung, Anmeldung) ist kein Nachweis und zählt als Fehlschlag.
    // Erwartet offen: 200 ist erreichbar; Varianten dürfen weiterleiten oder fehlen.
    const login = r.status === 401 || (r.status === 302 && (r.headers.get('location') ?? '').includes('cdn-cgi/access'));
    const bewertung: Pruefzeile['bewertung'] = o.erwartetGesperrt
      ? (r.status === 403 && !kontrolltext ? 'gesperrt' : login ? 'login' : r.status === 200 || kontrolltext ? 'OFFEN' : 'UNKLAR')
      : (login ? 'login' : r.status === 200 || kontrolltext ? 'erreichbar' : 'info');
    zeilen.push({ url: u, status: r.status, quelle, kontrolltext, bewertung });
  }
  return { zeilen, offen: zeilen.filter((z) => z.bewertung === 'OFFEN' || z.bewertung === 'login' || z.bewertung === 'UNKLAR').length, mitInhalt: zeilen.filter((z) => z.kontrolltext).length };
}
