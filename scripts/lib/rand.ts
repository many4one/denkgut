// Lokale Simulation des Cloudflare-Rands für A0:
//   Anfrage → Zugangsschutz (simuliert Access) → Sperrregeln (simuliert WAF,
//   unabhängig von der ausgelieferten Version) → Zwischenspeicher → statische Dateien
//   (simuliert Workers Static Assets mit auto-trailing-slash und 404-Seite).
//   Vorher wird der Pfad wie bei der Zonen-Normalisierung von Cloudflare
//   bereinigt; die Sperrprüfung wertet dieselbe Semantik aus wie der erzeugte
//   Regelausdruck (src/lib/adressen.ts).
// Die Simulation ersetzt keinen Nachweis beim Anbieter.
import { createServer, type Server } from 'node:http';
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, extname, resolve, sep } from 'node:path';
import { anfrageGesperrt, normalisierePfad, zonenNormalisierung, STANDPFAD } from '../../src/lib/adressen.ts';
import { aktiveSperren, type Sperrstand } from '../../src/lib/vertrag.ts';

const TYPEN: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.xml': 'application/rss+xml; charset=utf-8', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
};

export interface RandOptionen {
  /** Liefert den Ordner der aktiven Bereitstellung (wird je Anfrage gelesen). */
  wurzel: () => string;
  /** Liefert den aktuellen Sperrstand; null = keine Sperrprüfung (nur für den Aufbau). */
  sperrstand?: () => Sperrstand;
  /** Simulierter Zugangsschutz: erwartetes Token. */
  zugangstoken?: string;
  zwischenspeicher?: boolean;
}

interface Antwort { status: number; headers: Record<string, string>; body: Buffer }

/** Datei unter genau dieser Schreibweise (wie beim Anbieter, auch auf macOS/APFS ohne Groß-/Kleinunterscheidung). */
function datei(wurzel: string, pfad: string): string | null {
  const basis = resolve(wurzel);
  const ziel = resolve(wurzel, '.' + pfad);
  if (ziel === basis || !ziel.startsWith(basis + sep)) return null;
  let ort = basis;
  for (const teil of ziel.slice(basis.length + 1).split(sep)) {
    if (!existsSync(ort) || !statSync(ort).isDirectory() || !readdirSync(ort).includes(teil)) return null;
    ort = join(ort, teil);
  }
  return statSync(ort).isFile() ? ort : null;
}

function statisch(wurzel: string, rohpfad: string): Antwort {
  let pfad: string;
  try { pfad = decodeURIComponent(rohpfad.split('?')[0]); } catch { return { status: 400, headers: {}, body: Buffer.from('Ungültige Adresse') }; }
  if (pfad.includes('\0')) return { status: 400, headers: {}, body: Buffer.from('Ungültige Adresse') };
  // _redirects (einfaches Format: von nach code)
  const red = join(wurzel, '_redirects');
  if (existsSync(red)) {
    for (const z of readFileSync(red, 'utf8').split('\n')) {
      const [von, nach, code] = z.trim().split(/\s+/);
      if (von && nach && !von.startsWith('#') && von === pfad) return { status: Number(code ?? 302), headers: { location: nach }, body: Buffer.alloc(0) };
    }
  }
  // Wie Workers Static Assets: _headers und _redirects werden nie als Datei ausgeliefert.
  // html_handling „auto-trailing-slash“ genau nach der Tabelle der Anbieter-Doku
  // (workers/static-assets/routing/advanced/html-handling.mdx), Schreibweise exakt:
  //   /file 200 (file.html) · /file.html, /file/, /file/index, /file/index.html → 307 /file
  //   /folder → 307 /folder/ · /folder/ 200 (folder/index.html) · /folder.html, /folder/index, /folder/index.html → 307 /folder
  if (pfad === '/_headers' || pfad === '/_redirects') return nichtGefunden(wurzel);
  const weiter = (nach: string): Antwort => ({ status: 307, headers: { location: nach || '/' }, body: Buffer.alloc(0) });
  const html = (f: string): Antwort => ({ status: 200, headers: { 'content-type': TYPEN['.html'] }, body: readFileSync(f) });
  const hat = (p: string) => p !== '' && datei(wurzel, p) !== null;
  for (const endung of ['/index.html', '/index']) {
    if (pfad.endsWith(endung)) {
      const b = pfad.slice(0, -endung.length);
      if (hat(b + '/index.html') || hat(b + '.html')) return weiter(b);
    }
  }
  if (pfad.endsWith('.html')) {
    const b = pfad.slice(0, -'.html'.length);
    if (hat(pfad) || hat(b + '/index.html')) return weiter(b);
  }
  if (pfad.endsWith('/')) {
    const f = datei(wurzel, pfad + 'index.html');
    if (f) return html(f);
    if (pfad !== '/' && hat(pfad.slice(0, -1) + '.html')) return weiter(pfad.slice(0, -1));
    return nichtGefunden(wurzel);
  }
  if (!extname(pfad)) {
    const f = datei(wurzel, pfad + '.html');
    if (f) return html(f);
    if (hat(pfad + '/index.html')) return weiter(pfad + '/');
  }
  const f = datei(wurzel, pfad);
  if (f) return { status: 200, headers: { 'content-type': TYPEN[extname(f)] ?? 'application/octet-stream' }, body: readFileSync(f) };
  return nichtGefunden(wurzel);
}

function nichtGefunden(wurzel: string): Antwort {
  const nf = datei(wurzel, '/404.html');
  return { status: 404, headers: { 'content-type': TYPEN['.html'] }, body: nf ? readFileSync(nf) : Buffer.from('Nicht gefunden') };
}

export function starteRand(o: RandOptionen, port = 0): Promise<{ server: Server; url: string; cache: Map<string, Antwort>; protokoll: string[] }> {
  const cache = new Map<string, Antwort>();
  const protokoll: string[] = [];
  const server = createServer((req, res) => {
    const roh = req.url ?? '/';
    const senden = (a: Antwort, quelle: string) => {
      protokoll.push(`${a.status} ${quelle} ${roh}`);
      // Keine wiederverwendeten Verbindungen: jede Prüfung ist ein frischer Abruf.
      res.writeHead(a.status, { ...a.headers, 'x-sim-quelle': quelle, connection: 'close' });
      res.end(req.method === 'HEAD' ? undefined : a.body);
    };
    // 1. Zugangsschutz
    if (o.zugangstoken) {
      const cookie = req.headers.cookie ?? '';
      const ok = req.headers['cf-access-jwt-assertion'] === o.zugangstoken || cookie.split(/;\s*/).includes(`CF_Authorization=${o.zugangstoken}`);
      if (!ok) return senden({ status: 401, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: Buffer.from('Anmeldung erforderlich (simulierter Zugangsschutz).') }, 'zugang');
    }
    // 2. Sperrregeln vor jeder Auslieferung, auch vor dem Zwischenspeicher
    if (o.sperrstand) {
      let stand: Sperrstand;
      try { stand = o.sperrstand(); } catch {
        return senden({ status: 503, headers: {}, body: Buffer.from('Sperrstand nicht lesbar – vorsorglich keine Auslieferung.') }, 'sperre-unklar');
      }
      const s = anfrageGesperrt(roh, stand.sperren);
      if (s) return senden({ status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: Buffer.from('Gesperrt.') }, `sperre:${s.id}`);
      // Die Standdatei ist von der Gesamtsperre ausgenommen. Unter Gesamtsperre wird sie nur ausgeliefert,
      // wenn sie genau einen Digest enthält, damit über sie nie anderer Inhalt sichtbar wird.
      if (aktiveSperren(stand).some((x) => x.art === 'gesamt') && zonenNormalisierung(roh) === STANDPFAD) {
        const d = datei(o.wurzel(), STANDPFAD);
        if (!d || !/^[0-9a-f]{64}\n$/.test(readFileSync(d, 'utf8'))) {
          return senden({ status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: Buffer.from('Gesperrt.') }, 'sperre:standdatei-unklar');
        }
      }
    }
    // 3. Zwischenspeicher
    // Schlüssel enthält die aktive Bereitstellung: Nach einem Wechsel (neuer Upload,
    // Rückrollen) liefert der Zwischenspeicher nie Inhalte einer anderen Version aus.
    // Beim Anbieter ist das eine Annahme; deshalb nach jedem Entsperren den Cache leeren.
    const wurzel = o.wurzel();
    const schluessel = wurzel + '|' + normalisierePfad(roh) + '|' + roh;
    if (o.zwischenspeicher && cache.has(schluessel)) return senden(cache.get(schluessel)!, 'cache');
    // 4. Statische Dateien (nach der angenommenen Zonen-Normalisierung)
    const a = statisch(wurzel, zonenNormalisierung(roh));
    if (o.zwischenspeicher && a.status === 200) cache.set(schluessel, a);
    senden(a, 'ursprung');
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => {
    const adr = server.address();
    const p = typeof adr === 'object' && adr ? adr.port : port;
    ok({ server, url: `http://127.0.0.1:${p}`, cache, protokoll });
  }));
}
