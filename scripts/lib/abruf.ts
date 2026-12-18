// Abrufe am Rand (Testadresse oder Simulation), ohne dass der Client die Adresse umschreibt.
//
// Node-fetch normalisiert Pfade vor dem Senden (/./, /x/../, %2e%2e, Rückstrich). Dann prüft
// eine Variante nichts beim Anbieter. rohAbruf sendet den Pfad genau so, wie er übergeben wird.
import { request as httpAnfrage } from 'node:http';
import { request as httpsAnfrage } from 'node:https';

export interface RohAntwort { status: number; kopf: Record<string, string>; body: Buffer }

/** GET mit unverändertem Pfad. `hostKopf` ersetzt den Host-Header (z. B. in Großbuchstaben). */
export function rohAbruf(basis: string, pfad: string, kopf: Record<string, string> = {}, hostKopf?: string, zeitlimitMs = 30_000): Promise<RohAntwort> {
  const b = new URL(basis);
  const anfrage = b.protocol === 'https:' ? httpsAnfrage : httpAnfrage;
  return new Promise((ok, fehler) => {
    const q = anfrage({
      protocol: b.protocol, hostname: b.hostname, port: b.port || undefined, method: 'GET',
      // Pfad unverändert; die Basis darf selbst einen Pfad haben (z. B. hinter einem Prüfserver).
      path: (b.pathname === '/' ? '' : b.pathname.replace(/\/$/, '')) + pfad,
      headers: { ...kopf, host: hostKopf ?? b.host, connection: 'close' },
      servername: b.hostname, // TLS immer mit dem echten Namen, auch wenn der Host-Header abweicht
      timeout: zeitlimitMs,
    }, (r) => {
      const teile: Buffer[] = [];
      r.on('data', (c: Buffer) => teile.push(c));
      r.on('end', () => {
        const k: Record<string, string> = {};
        for (const [n, v] of Object.entries(r.headers)) if (v !== undefined) k[n.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
        ok({ status: r.statusCode ?? 0, kopf: k, body: Buffer.concat(teile) });
      });
      r.on('error', fehler);
    });
    q.on('timeout', () => q.destroy(new Error(`Zeitüberschreitung nach ${zeitlimitMs} ms`)));
    q.on('error', fehler);
    q.end();
  });
}

/** Weiterleitung oder Status, an dem man die Anmeldung von Cloudflare Access erkennt. */
export function istAnmeldung(status: number, kopf: Record<string, string>): boolean {
  const ort = kopf.location ?? '';
  return ((status === 301 || status === 302 || status === 303 || status === 307 || status === 308) && /cloudflareaccess\.com|\/cdn-cgi\/access\//.test(ort));
}

/**
 * Gastabruf ohne Zugangsdaten. Belegt, dass vor dem Inhalt eine Anmeldung steht.
 * Abgefragt wird die Standdatei: Keine Sperrregel trifft sie (auch die Gesamtsperre nimmt sie aus),
 * also kann dort nur Access eine Anmeldung verlangen. Als Anmeldung zählen nur die Weiterleitung
 * zur Access-Anmeldung und 401. Eine 403 zählt nie: Sie kann von einer WAF-Regel, dem Bot-Schutz
 * (cf-mitigated) oder einer fremden Regel stammen, die WAF läuft vor Access.
 */
export async function gastAbruf(basis: string): Promise<{ erreichbar: boolean; geschuetzt: boolean; status: number; hinweis: string }> {
  try {
    const a = await rohAbruf(basis, '/denkgut-stand.txt', { accept: 'text/html' });
    const geschuetzt = istAnmeldung(a.status, a.kopf) || a.status === 401;
    const mitigated = a.kopf['cf-mitigated'] !== undefined;
    const hinweis = geschuetzt
      ? `Gast sieht Anmeldung (${a.status}${a.kopf.location ? ' → ' + a.kopf.location : ''})`
      : a.status === 403
        ? `Gast erhält 403 ohne Access-Merkmal${mitigated ? ' (cf-mitigated: Challenge/Bot-Schutz)' : ' (WAF- oder fremde Regel?)'}; das belegt keinen Zugangsschutz`
        : `Gast erhält ${a.status} ohne Anmeldung`;
    return { erreichbar: true, geschuetzt, status: a.status, hinweis };
  } catch (e) {
    return { erreichbar: false, geschuetzt: false, status: 0, hinweis: `keine Verbindung: ${e instanceof Error ? e.message : e}` };
  }
}

// ---- Randadressen (Workers Static Assets, html_handling „auto-trailing-slash“) ----
// Belegt in der Cloudflare-Doku (workers/static-assets/routing/advanced/html-handling.mdx,
// workers/static-assets/headers.mdx, …/redirects.mdx):
//   /ordner/index.html → 307 auf /ordner/,  /datei.html → 307 auf /datei,
//   _headers und _redirects werden nicht als Datei ausgeliefert,
//   eine unbekannte Adresse liefert mit „404-page“ die 404.html mit Status 404.

/** Adresse, unter der der Rand eine Datei mit 200 ausliefert; null, wenn er sie nie direkt ausliefert. */
export function randAdresse(pfad: string): string | null {
  if (pfad === '/_headers' || pfad === '/_redirects' || pfad === '/404.html') return null;
  if (pfad === '/index.html' || pfad.endsWith('/index.html')) return pfad.slice(0, -'index.html'.length);
  if (pfad.endsWith('.html')) return pfad.slice(0, -'.html'.length);
  return pfad;
}

/** Adresse, die es sicher nicht gibt: liefert die 404-Seite. */
export const UNBEKANNTE_ADRESSE = '/denkgut-gibt-es-nicht-404-probe/';

export interface Randprobe { url: string; pfad: string; sha256: string; status: 200 | 404 }

/** Abrufe, die einen Dateisatz am Rand vollständig belegen (ohne nie ausgelieferte Dateien). */
export function randProben(dateien: { pfad: string; sha256: string }[]): Randprobe[] {
  const proben: Randprobe[] = [];
  for (const d of dateien) {
    const url = randAdresse(d.pfad);
    if (url !== null) proben.push({ url, pfad: d.pfad, sha256: d.sha256, status: 200 });
  }
  const nf = dateien.find((d) => d.pfad === '/404.html');
  if (nf) proben.push({ url: UNBEKANNTE_ADRESSE, pfad: nf.pfad, sha256: nf.sha256, status: 404 });
  return proben;
}
