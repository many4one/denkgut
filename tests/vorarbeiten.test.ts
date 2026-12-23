// Vorarbeiten V1–V9 für den Cloudflare-Versuch (docs/cloudflare-versuch-plan.md, Abschnitt 3).
// Nachgebildet werden: der Rand von Cloudflare (Access vor allem, dann Sperrregel, dann Workers
// Static Assets mit auto-trailing-slash), die Regel-API und wrangler (stellt wirklich bereit).
// Nur erfundene Daten, nur lokale Server; Cloudflare selbst wird nie angesprochen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, unlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { arbeitskopie, skript, F1, F2, KONTROLLE_ALPHA, KONTROLLE_BETA } from './hilfen.ts';
import { starteRand } from '../scripts/lib/rand.ts';
import { cloudflareAusdruck, cloudflareGesamtAusdruck } from '../src/lib/adressen.ts';
import { sperrstandAusRegeln, type CfRegel } from '../src/lib/sperrstand.ts';

const HOST = 'a0-test.example.org';
const F1P = '/publikationen/standmitteilung-test/f1/';

const lauf = (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => new Promise<{ status: number; ausgabe: string }>((fertig) => {
  const c = spawn(process.execPath, [join('scripts', `${name}.ts`), ...args], { cwd: w, env: { ...process.env, DENKGUT_SPERRSTAND: undefined, DENKGUT_AUSGABE: undefined, CI: undefined, DENKGUT_ADRESSBUCH_FEST: undefined, DENKGUT_TEST_HOST: undefined, ...env } as NodeJS.ProcessEnv });
  let a = '';
  c.stdout.on('data', (d) => (a += d)); c.stderr.on('data', (d) => (a += d));
  c.on('close', (status) => fertig({ status: status ?? -1, ausgabe: a }));
});
const okL = async (w: string, name: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = await lauf(w, name, args, env);
  assert.equal(r.status, 0, `${name} ${args.join(' ')}:\n${r.ausgabe}`);
  return r.ausgabe;
};

async function hoeren(s: Server): Promise<string> {
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}

/**
 * Nachgebildeter Versuchsaufbau in einer Arbeitskopie:
 * - Regel-API (lesen), Regeln in `regeln`
 * - Rand: ohne Service-Token 302 zur Access-Anmeldung (abschaltbar), mit Token weiter an die
 *   Randsimulation über der aktiven Bereitstellung in .sim/ziel; `mitigiert` liefert für Pfade 403 + cf-mitigated
 * - wrangler-Ersatz: --dry-run ändert nichts, deploy kopiert den Asset-Ordner als neue Bereitstellung
 */
async function versuchsaufbau(w: string) {
  const regeln: CfRegel[] = [];
  const zustand = { access: true, mitigiert: new Set<string>(), wranglerFehler: false };
  const api = createServer((q, r) => {
    r.writeHead(q.url?.includes('/rulesets/phases/http_request_firewall_custom/entrypoint') ? 200 : 404, { 'content-type': 'application/json', connection: 'close' });
    r.end(JSON.stringify({ success: true, result: { id: 'rs', rules: regeln } }));
  });
  const aktiv = () => { const a = join(w, '.sim/ziel/aktiv.json'); return existsSync(a) ? join(w, '.sim/ziel/versionen', JSON.parse(readFileSync(a, 'utf8')).version) : join(w, '.sim/ziel/leer'); };
  mkdirSync(join(w, '.sim/ziel/leer'), { recursive: true });
  const sim = await starteRand({ wurzel: aktiv, sperrstand: () => sperrstandAusRegeln(regeln.filter((x) => x.enabled !== false)) });
  const rand = createServer(async (q, r) => {
    const roh = q.url ?? '/';
    if (zustand.access && !q.headers['cf-access-client-id']) {
      r.writeHead(302, { location: `https://beispiel.cloudflareaccess.com/cdn-cgi/access/login/${HOST}`, connection: 'close' }); r.end(); return;
    }
    if (zustand.mitigiert.has(roh)) { r.writeHead(403, { 'cf-mitigated': 'challenge', connection: 'close' }); r.end('Bitte bestätigen'); return; }
    // Unverändert an die Simulation weiterreichen (eigener Rohabruf, kein fetch)
    const { rohAbruf } = await import('../scripts/lib/abruf.ts');
    const a = await rohAbruf(sim.url, roh);
    r.writeHead(a.status, { ...a.kopf, connection: 'close' }); r.end(a.body);
  });
  const apiUrl = await hoeren(api);
  const randUrl = await hoeren(rand);
  // wrangler-Ersatz
  const bin = join(w, '.sim/ersatz-bin');
  mkdirSync(bin, { recursive: true });
  const aufrufe = join(w, '.sim/wrangler-aufrufe.txt');
  const schalter = join(w, '.sim/wrangler-fehler');
  writeFileSync(join(bin, 'npx'), `#!/usr/bin/env node
import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(aufrufe)}, a.join(' ') + '\\n');
if (fs.existsSync(${JSON.stringify(schalter)})) process.exit(1);
if (a.includes('--dry-run')) process.exit(0);
const k = JSON.parse(fs.readFileSync(a[a.indexOf('--config') + 1], 'utf8'));
const v = 'cf-' + Date.now() + '-' + Math.random().toString(16).slice(2, 6);
fs.cpSync(k.assets.directory, path.join('.sim/ziel/versionen', v), { recursive: true });
fs.writeFileSync('.sim/ziel/aktiv.json', JSON.stringify({ version: v }));
`);
  chmodSync(join(bin, 'npx'), 0o755);
  const env = {
    DENKGUT_CF_API: apiUrl, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE_LESEN: 'nur-test',
    DENKGUT_BASIS_URL: `https://${HOST}`, DENKGUT_TEST_HOST: HOST, DENKGUT_TEST_RAND: randUrl,
    CF_ACCESS_CLIENT_ID: 'test-id', CF_ACCESS_CLIENT_SECRET: 'test-geheim', PATH: `${bin}:${process.env.PATH}`, DENKGUT_LEERTEST_WARTEN: '0',
    DENKGUT_TESTLAUF: '1', DENKGUT_NB_ABSTAND: '0',
  };
  return {
    regeln, zustand, env, randUrl, aufrufe, aktiv,
    wranglerFehler: (an: boolean) => (an ? writeFileSync(schalter, '1') : existsSync(schalter) && unlinkSync(schalter)),
    schliessen: () => { api.close(); rand.close(); sim.server.close(); },
  };
}

test('V3: Leertest belegt Zugangsschutz ohne Inhalte; ohne Access wird kein Inhalt hochgeladen', async () => {
  const w = arbeitskopie('v3');
  const v = await versuchsaufbau(w);
  try {
    // Ohne Access: Leertest scheitert ausdrücklich
    v.zustand.access = false;
    let r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /ACCESS FEHLT/);
    assert.match(readFileSync(v.aufrufe, 'utf8'), /deploy --dry-run[^\n]*\n[^\n]*deploy --config/, 'erst Trockenlauf, dann Bereitstellung');
    assert.equal(readFileSync(join(v.aktiv(), 'index.html'), 'utf8').includes('leer'), true, 'nur der leere Ordner bereitgestellt');
    // Inhalt wird ohne Access nicht hochgeladen
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /ACCESS FEHLT/);
    assert.ok(!readFileSync(join(v.aktiv(), 'index.html'), 'utf8').includes('Denkgut'), 'kein Inhalt am Ziel');
    // Mit Access: Leertest besteht
    v.zustand.access = true;
    const out = await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    assert.match(out, /Leertest bestanden: Gast sieht Anmeldung \(302/);
    // Leertest ohne Host oder für einen Simulationshost: Abbruch
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], { ...v.env, DENKGUT_TEST_HOST: 'denkgut-test.invalid' });
    assert.equal(r.status, 1); assert.match(r.ausgabe, /DENKGUT_TEST_HOST/);
  } finally { v.schliessen(); }
});

test('V1 / V6: Upload zu Cloudflare wird bestätigt (Randadressen) – und nur mit geprüften Dateien', async () => {
  const w = arbeitskopie('v1');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    // V1: Vor der Korrektur rief die Nachprüfung …/index.html und /_headers ab und endete „unklar“.
    const out = await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.match(out, /Bestätigt: Ziel liefert Digest/);
    assert.match(out, /Zugangsschutz: Gast sieht Anmeldung/);
    assert.equal((await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env)).status, 0);
    // V6: Eine Datei am Ziel verändert, Standdatei stimmt weiter → nie „wirksam“
    appendFileSync(join(v.aktiv(), 'ueber/index.html'), '<!-- verändert -->');
    let r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 2, r.ausgabe); assert.match(r.ausgabe, /ABWEICHUNG/);
    // Offener Versuch, dessen Standdatei stimmt, eine Datei aber nicht: zustand bestätigt ihn nicht
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    writeFileSync(join(w, '.protokoll/uebertragungen.jsonl'), readFileSync(join(w, '.protokoll/uebertragungen.jsonl'), 'utf8')
      + JSON.stringify({ id: 'u-offen', status: 'unklar', zeit: '2026-12-18T10:00:00Z', ziel: 'cloudflare', host: HOST, digest: JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/freigabe.json'), 'utf8')).digest, version: 'u-offen' }) + '\n');
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.notEqual(r.status, 0, r.ausgabe);
    assert.doesNotMatch(r.ausgabe, /wirksam-nach-zustandspruefung/);
    // Ohne lokale Ausgabe mit diesem Digest bleiben die Dateien ungeprüft: ebenfalls keine Bestätigung
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], { ...v.env, DENKGUT_AUSGABE: join(w, 'gibt-es-nicht') });
    assert.notEqual(r.status, 0, r.ausgabe); assert.doesNotMatch(r.ausgabe, /wirksam-nach-zustandspruefung/);
    // Datei repariert: Jetzt (und nur jetzt) ist der offene Versuch wirksam
    const original = readFileSync(join(w, 'ausgabe/site/ueber/index.html'));
    writeFileSync(join(v.aktiv(), 'ueber/index.html'), original);
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 0, r.ausgabe); assert.match(r.ausgabe, /wirksam-nach-zustandspruefung/);
  } finally { v.schliessen(); }
});

test('V8: 403 außerhalb einer Sperre (Bot-Schutz) und 403 mit cf-mitigated sind nie eine Sperre', async () => {
  const w = arbeitskopie('v8');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    // Bot-Schutz trifft eine ungesperrte Seite: Nachprüfung ergibt keinen bestätigten Stand
    v.zustand.mitigiert.add('/ueber/');
    const r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /403 außerhalb jeder aktiven Sperre/);
    v.zustand.mitigiert.clear();
    await okL(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    // pruefen:extern: Die Dateien von f1 liefern 403 mit cf-mitigated statt Sperrregel → nicht bestanden
    const basis = ['--basis', v.randUrl, '--fassung', F1];
    await okL(w, 'pruefen-extern', [...basis, '--kontrolltext', KONTROLLE_ALPHA, '--offen'], v.env);
    for (const p of [F1P, F1P + 'standmitteilung-test-f1.pdf', F1P + 'uebernahme/']) v.zustand.mitigiert.add(p);
    const e = await lauf(w, 'pruefen-extern', [...basis, '--vergleich', F2, '--vergleich-text', KONTROLLE_BETA], v.env);
    assert.equal(e.status, 1, e.ausgabe); assert.match(e.ausgabe, /mit cf-mitigated/);
  } finally { v.schliessen(); }
});

test('V2 / V7: pruefen:extern belegt Lesbarkeit unter Randadressen und sendet Varianten unverändert', async () => {
  const w = arbeitskopie('v2');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    const basis = ['--basis', v.randUrl, '--fassung', F1];
    // V2: Vorher-Nachweis entsteht, obwohl der Rand …/index.html umleitet
    const vorher = await okL(w, 'pruefen-extern', [...basis, '--kontrolltext', KONTROLLE_ALPHA, '--offen'], v.env);
    assert.match(vorher, /Bestanden: \d+ Dateien lesbar/);
    const nachweis = JSON.parse(readFileSync(join(w, `.protokoll/pruefung-vorher-${F1}.json`), 'utf8'));
    assert.ok(nachweis.lesbar.includes(F1P) && !nachweis.lesbar.some((u: string) => u.endsWith('index.html')), 'Randadressen im Nachweis');
    // Sperre bei „Cloudflare“ (Regel aus dem Verzeichnis), dann Prüfung
    const verz = JSON.parse(readFileSync(join(w, 'ausgabe/kontrolle/verzeichnis.json'), 'utf8'));
    const e = verz.fassungen.find((x: { fassung: string }) => x.fassung === F1);
    v.regeln.push({ id: 'r1', description: `denkgut-sperre|s-v2|gezielt|${F1}|2026-12-18`, expression: cloudflareAusdruck(HOST, e.sperrpfade_gezielt), action: 'block', enabled: true });
    const nach = await okL(w, 'pruefen-extern', [...basis, '--vergleich', F2, '--vergleich-text', KONTROLLE_BETA], v.env);
    // V7: Die Varianten kamen unverändert am Rand an (fetch hätte /./ und /x/../ entfernt)
    for (const roh of ['/./', '/x/../', '%2e%2e', '%252F', '\\']) assert.ok(nach.includes(roh), `Variante ${roh} geprüft`);
    assert.match(nach, /\[HOST\]/);
    assert.match(nach, /alle unverändert gesendet/);
  } finally { v.schliessen(); }
});

test('V7: Abruf sendet den Pfad unverändert und kann den Host-Header groß schreiben', async () => {
  const { rohAbruf } = await import('../scripts/lib/abruf.ts');
  const gesehen: string[] = [];
  const s = createServer((q, r) => { gesehen.push(`${q.headers.host} ${q.url}`); r.writeHead(200, { connection: 'close' }); r.end('ok'); });
  const url = await hoeren(s);
  try {
    for (const p of ['/a/./b/', '/a/x/../b/', '/a/%2e%2e/b/', '/a\\b/', '/a%252Fb/']) await rohAbruf(url, p);
    await rohAbruf(url, '/a/', {}, 'A0-TEST.EXAMPLE.ORG');
    assert.deepEqual(gesehen.map((g) => g.split(' ')[1]), ['/a/./b/', '/a/x/../b/', '/a/%2e%2e/b/', '/a\\b/', '/a%252Fb/', '/a/']);
    assert.equal(gesehen.at(-1)!.split(' ')[0], 'A0-TEST.EXAMPLE.ORG');
    // Zum Vergleich: fetch schreibt um
    gesehen.length = 0;
    await fetch(url + '/a/./b/');
    assert.equal(gesehen[0].split(' ')[1], '/a/b/', 'fetch normalisiert (deshalb Rohabruf)');
  } finally { s.close(); }
});

test('V4: Gesamtsperre ist von außen messbar (Standdatei als Positivkontrolle)', async () => {
  const w = arbeitskopie('v4');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    const g = ['--basis', v.randUrl, '--gesamt', '--kontrolltext', KONTROLLE_ALPHA];
    // Ohne Gesamtsperre: nicht bestanden
    let r = await lauf(w, 'pruefen-extern', g, v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /NICHT BESTANDEN/);
    // Mit Gesamtsperre nach Notfallblatt: bestanden; früher brach die Prüfung an /ueber/ ab
    v.regeln.push({ id: 'g1', description: 'denkgut-sperre|s-g|gesamt||2026-12-18', expression: cloudflareGesamtAusdruck(HOST), action: 'block', enabled: true });
    const out = await okL(w, 'pruefen-extern', g, v.env);
    assert.match(out, /Bestanden: Standdatei lesbar, alle \d+ Adressen eindeutig gesperrt/);
    // Ohne Service-Token (Anmeldung statt Standdatei): keine Messung
    r = await lauf(w, 'pruefen-extern', g, { ...v.env, CF_ACCESS_CLIENT_ID: '' });
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Positivkontrolle \/denkgut-stand\.txt/);
    // Upload unter Gesamtsperre: nur Standdatei prüfbar → nicht „bestätigt“
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--trotz-gesamtsperre'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Dateien sind ungeprüft/);
  } finally { v.schliessen(); }
});

test('V5: Gescheiterte Erstbereitstellung lässt sich begründet klären, sonst nicht', async () => {
  const w = arbeitskopie('v5');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    v.wranglerFehler(true);
    let r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Zielstand ist unklar/);
    // Host antwortet (Leertest steht noch): --nicht-bereitgestellt wird abgelehnt
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare', '--nicht-bereitgestellt', 'Test, Rechte fehlten'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /antwortet/);
    // Host antwortet nicht (z. B. Custom Domain nie angelegt): begründet „nicht wirksam“
    const tot = { ...v.env, DENKGUT_TEST_RAND: 'http://127.0.0.1:9' };
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare', '--nicht-bereitgestellt'], tot);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Begründung/);
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare', '--nicht-bereitgestellt', 'Test, Rechte fehlten'], tot);
    assert.equal(r.status, 0, r.ausgabe); assert.match(r.ausgabe, /nicht-wirksam/);
    // Danach geht es normal weiter
    v.wranglerFehler(false);
    const out = await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.match(out, /Bestätigt/);
    // Nach einem bestätigten Stand gibt es diesen Ausweg nicht mehr
    v.wranglerFehler(true);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 1);
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare', '--nicht-bereitgestellt', 'Test'], tot);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /schon einen bestätigten Stand/);
  } finally { v.schliessen(); }
});

test('V9: sperren schickt nie eine Regel für einen Simulationshost an Cloudflare', () => {
  const w = arbeitskopie('v9');
  skript(w, 'sim', ['einrichten']);
  assert.equal(skript(w, 'bauen').status, 0);
  // Simulations-Verzeichnis (Host denkgut-test.invalid), aber CF_ZONE_ID gesetzt: kein Aufruf, Abbruch
  const api = { DENKGUT_CF_API: 'http://127.0.0.1:9', CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE: 'nur-test' };
  let r = skript(w, 'sperren', ['--fassung', F1, '--grund', 'Test'], api);
  assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /DENKGUT_TEST_HOST/);
  assert.doesNotMatch(r.ausgabe, /gesetzt/);
  r = skript(w, 'sperren', ['--gesamt', '--grund', 'Test'], api);
  assert.equal(r.status, 1, r.ausgabe); assert.doesNotMatch(r.ausgabe, /gesetzt/);
  r = skript(w, 'sperren', ['--gesamt', '--grund', 'Test'], { ...api, DENKGUT_TEST_HOST: 'denkgut-test.invalid' });
  assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /Simulationshost/);
});

// ---- Gegenprüfung der Vorarbeiten (Befunde aus der unabhängigen Prüfung) ----

test('Gegenprüfung: Eine 403 (Bot-Schutz oder Sperrregel) belegt nie einen Zugangsschutz', async () => {
  const w = arbeitskopie('gp-gast');
  const v = await versuchsaufbau(w);
  try {
    // Kein Access, Bot-Schutz antwortet mit 403 + cf-mitigated: Leertest darf nicht bestehen
    v.zustand.access = false;
    v.zustand.mitigiert.add('/denkgut-stand.txt');
    let r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /ACCESS FEHLT[^\n]*cf-mitigated/);
    v.zustand.mitigiert.clear();
    // Mit Access hochladen, dann Gesamtsperre und Access entfernt: Die WAF-403 auf „/“ ist kein Zugangsschutz.
    v.zustand.access = true;
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    v.regeln.push({ id: 'g1', description: 'denkgut-sperre|s-g|gesamt||2026-12-18', expression: cloudflareGesamtAusdruck(HOST), action: 'block', enabled: true });
    v.zustand.access = false;
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    const vorher = readFileSync(v.aufrufe, 'utf8');
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--trotz-gesamtsperre'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /ACCESS FEHLT/);
    assert.equal(readFileSync(v.aufrufe, 'utf8'), vorher, 'wrangler nicht aufgerufen');
  } finally { v.schliessen(); }
});

test('Gegenprüfung: Testumleitung des Rands nur im Testlauf; Leertest prüft das Ziel selbst', async () => {
  const w = arbeitskopie('gp-umleitung');
  const v = await versuchsaufbau(w);
  try {
    let r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], { ...v.env, DENKGUT_TESTLAUF: undefined as unknown as string });
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /DENKGUT_TESTLAUF/);
    assert.ok(!existsSync(v.aufrufe), 'wrangler nicht aufgerufen');
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], { ...v.env, DENKGUT_TESTLAUF: undefined as unknown as string });
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /DENKGUT_TESTLAUF/);
    // Bestätigter Stand, danach frisches Protokoll (z. B. anderer Rechner): Leertest verweigert
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    await okL(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], { ...v.env, DENKGUT_PROTOKOLL: join(w, '.protokoll-neu/p.jsonl') });
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /liefert schon einen Stand/);
  } finally { v.schliessen(); }
});

test('Gegenprüfung: zustand prüft Dateien mit der beim Upload gesicherten Liste, auch nach Neuaufbau', async () => {
  const w = arbeitskopie('gp-liste');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'hochladen', ['--ziel', 'cloudflare', '--leertest'], v.env);
    await okL(w, 'bauen', [], v.env);
    await okL(w, 'bestaetigen', ['--ziel', 'cloudflare', '--ja'], v.env);
    // Bot-Schutz auf einer Datei während der Nachprüfung: Versuch bleibt unklar
    v.zustand.mitigiert.add('/ueber/');
    let r = await lauf(w, 'hochladen', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 1, r.ausgabe); assert.match(r.ausgabe, /keinen bestätigten Stand/);
    v.zustand.mitigiert.clear();
    // Lokale Ausgabe weg (Neuaufbau mit anderem Digest): zustand klärt trotzdem Datei für Datei
    rmSync(join(w, 'ausgabe'), { recursive: true, force: true });
    let out = await okL(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.match(out, /wirksam-nach-zustandspruefung/);
    // Ohne offenen Versuch: verändert der Rand eine Datei, meldet zustand die Abweichung
    v.zustand.mitigiert.add('/ueber/');
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 2, r.ausgabe); assert.match(r.ausgabe, /ABWEICHUNG/);
    v.zustand.mitigiert.clear();
    // Ohne gesicherte Liste und ohne Ausgabe: kein „liefert den bestätigten Stand“ mit Exit 0
    rmSync(join(w, '.protokoll/dateilisten'), { recursive: true, force: true });
    r = await lauf(w, 'zustand', ['--ziel', 'cloudflare'], v.env);
    assert.equal(r.status, 3, r.ausgabe); assert.match(r.ausgabe, /Dateien sind aber ungeprüft/);
    out = r.ausgabe;
    assert.doesNotMatch(out, /Ziel liefert den zuletzt bestätigten Stand/);
  } finally { v.schliessen(); }
});

test('Gegenprüfung: sperren prüft den Host auch für die Gesamtsperre streng', async () => {
  const w = arbeitskopie('gp-host');
  const v = await versuchsaufbau(w);
  try {
    await okL(w, 'bauen', [], v.env); // Verzeichnis der Testadresse a0-test.example.org
    const api = { ...v.env, CF_API_TOKEN_SPERRE: 'nur-test', DENKGUT_CF_API: 'http://127.0.0.1:9' };
    for (const h of ['andere.example.org', 'A0-test.example.org', 'a0-test.example.org.', 'a0-test.example.org:443', 'https://a0-test.example.org', 'x.localhost']) {
      const r = await lauf(w, 'sperren', ['--gesamt', '--grund', 'Test'], { ...api, DENKGUT_TEST_HOST: h });
      assert.equal(r.status, 1, `${h}: ${r.ausgabe}`); assert.match(r.ausgabe, /ABGEBROCHEN/, h);
      assert.doesNotMatch(r.ausgabe, /gesetzt|fetch failed/, h);
    }
  } finally { v.schliessen(); }
});

test('Gegenprüfung: pruefen:extern --gesamt sendet auch einen großgeschriebenen Host', async () => {
  const { pruefeGesamtsperre } = await import('../scripts/lib/sperrwirkung.ts');
  const digest = 'a'.repeat(64);
  // Rand, der die Gesamtsperre nur für den klein geschriebenen Host anwendet
  const s = createServer((q, r) => {
    const gross = (q.headers.host ?? '') !== (q.headers.host ?? '').toLowerCase();
    if (q.url === '/denkgut-stand.txt') { r.writeHead(200, { connection: 'close' }); r.end(digest + '\n'); return; }
    if (gross) { r.writeHead(200, { connection: 'close' }); r.end(KONTROLLE_ALPHA); return; }
    r.writeHead(403, { connection: 'close' }); r.end('Gesperrt.');
  });
  const url = (await hoeren(s)).replace('127.0.0.1', 'localhost');
  try {
    const e = await pruefeGesamtsperre({ basis: url, headers: {}, dateien: [{ pfad: '/ueber/index.html', sha256: digest }], kontrolltexte: [KONTROLLE_ALPHA] });
    assert.equal(e.bestanden, false);
    assert.ok(e.fehlschlaege.some((f) => f.includes('[HOST]')), e.fehlschlaege.join('\n'));
  } finally { s.close(); }
});

test('Gegenprüfung: Randsimulation folgt der Tabelle auto-trailing-slash und der Schreibweise', async () => {
  const wurzel = join(arbeitskopie('gp-tabelle'), '.sim/tabelle');
  mkdirSync(join(wurzel, 'folder'), { recursive: true });
  writeFileSync(join(wurzel, 'file.html'), 'Datei');
  writeFileSync(join(wurzel, 'folder/index.html'), 'Ordner');
  writeFileSync(join(wurzel, '404.html'), 'Nicht da');
  const sim = await starteRand({ wurzel: () => wurzel });
  const { rohAbruf } = await import('../scripts/lib/abruf.ts');
  // Zeilen aus workers/static-assets/routing/advanced/html-handling.mdx
  const tabelle: [string, number, string][] = [
    ['/file', 200, 'Datei'], ['/file.html', 307, '/file'], ['/file/', 307, '/file'], ['/file/index', 307, '/file'], ['/file/index.html', 307, '/file'],
    ['/folder', 307, '/folder/'], ['/folder.html', 307, '/folder'], ['/folder/', 200, 'Ordner'], ['/folder/index', 307, '/folder'], ['/folder/index.html', 307, '/folder'],
    ['/File', 404, 'Nicht da'], ['/FOLDER/', 404, 'Nicht da'], ['/file.HTML', 404, 'Nicht da'],
  ];
  try {
    for (const [p, status, erwartet] of tabelle) {
      const a = await rohAbruf(sim.url, p);
      assert.equal(a.status, status, p);
      assert.equal(status === 307 ? a.kopf.location : a.body.toString('utf8'), erwartet, p);
    }
  } finally { sim.server.close(); }
});

test('Ausgabeprüfung: Aufbau für eine öffentliche Adresse mit „.denkgut“ im Domainnamen besteht', async () => {
  // Gemeldet im echten Versuch: \.denkgut traf den Domainbestandteil der Testadresse (38 Treffer in 7 Dateien).
  const w = arbeitskopie('gp-domain');
  const api = createServer((_q, r) => {
    r.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
    r.end(JSON.stringify({ success: true, result: { id: 'rs', rules: [] } }));
  });
  const apiUrl = await hoeren(api);
  try {
    const out = await okL(w, 'bauen', [], { DENKGUT_CF_API: apiUrl, CF_ZONE_ID: 'z-test', CF_API_TOKEN_SPERRE_LESEN: 'nur-test', DENKGUT_BASIS_URL: 'https://a0-test.denkgut.example' });
    assert.doesNotMatch(out, /Interne Angabe/);
    const feed = readFileSync(join(w, 'ausgabe/site/feed.xml'), 'utf8');
    assert.match(feed, /https:\/\/a0-test\.denkgut\.example\//, 'Domain steht in der Ausgabe');
  } finally { api.close(); }
});
