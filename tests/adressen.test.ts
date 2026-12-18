import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalisierePfad, zonenNormalisierung, pfadTrifft, anfrageGesperrt, cloudflareAusdruck, cloudflareGesamtAusdruck, erstellePlan, adressbuchErgaenzen, leeresAdressbuch } from '../src/lib/adressen.ts';
import { pfadeAusAusdruck } from '../src/lib/sperrstand.ts';
import type { Paket, Sperre } from '../src/lib/vertrag.ts';
import { PROJEKT, F1, F2, DOSSIER } from './hilfen.ts';

const paket: Paket = JSON.parse(readFileSync(join(PROJEKT, 'daten/beispiel/paket.json'), 'utf8'));
const P = '/publikationen/standmitteilung-test/f1/';

test('Nebenformen einer Adresse werden auf den gesperrten Bereich abgebildet', () => {
  for (const v of [P, P.slice(0, -1), P + 'index.html', P.toUpperCase(), P.replace(/\//g, '//'), P.replace(/e/g, '%65'), '/publikationen/./standmitteilung-test/f1/', '/publikationen/x/../standmitteilung-test/f1/x.pdf', P + '?a=1', '/publikationen/standmitteilung-test/f1%2findex.html']) {
    assert.ok(pfadTrifft(v, { praefix: P }), `nicht erfasst: ${v}`);
  }
  assert.ok(!pfadTrifft('/publikationen/standmitteilung-test/f10/', { praefix: P }));
  assert.ok(!pfadTrifft('/publikationen/standmitteilung-test/f2/', { praefix: P }));
  assert.equal(normalisierePfad('/A/./b/../C//'), '/a/c/');
});

test('Gesamtsperre trifft alles, aufgehobene Sperren nichts', () => {
  const s: Sperre[] = [{ id: 'g', art: 'gesamt', pfade: [], seit: 'x', grund: 't', aufgehoben: { am: 'y', freigabe: 'z' } }];
  assert.equal(anfrageGesperrt('/', s), null);
  s.push({ id: 'g2', art: 'gesamt', pfade: [], seit: 'x', grund: 't' });
  assert.equal(anfrageGesperrt('/irgendwas', s)?.id, 'g2');
});

test('Cloudflare-Ausdruck lässt sich verlustfrei zurücklesen', () => {
  const pfade = [{ praefix: P }, { praefix: '/dossiers/vorsorge-test/f1/' }, { genau: '/feed.xml' }];
  const a = cloudflareAusdruck('test.example', pfade);
  assert.match(a, /^\(http\.host eq "test\.example" and \(/);
  assert.match(a, /lower\(url_decode\(http\.request\.uri\.path\)\)/);
  assert.deepEqual(pfadeAusAusdruck(a).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))), pfade.sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))));
});

test('Sperre von Fassung 1 nimmt auch das Dossier heraus, Fassung 2 bleibt aktuell', () => {
  const plan = erstellePlan(paket, { format: 'denkgut-a0/sperrstand/v1', sperren: [{ id: 's', art: 'gezielt', fassung: F1, pfade: [{ praefix: P }], seit: 'x', grund: 't' }] });
  assert.deepEqual(plan.artikel.map((a) => a.fassung.id), [F2]);
  assert.deepEqual(plan.sammlungen, []);
  assert.ok(plan.nichtVeroeffentlicht.some((n) => n.fassung === DOSSIER && n.grund.includes('kein stiller Austausch')));
  const v = plan.verzeichnis.find((x) => x.fassung === F1)!;
  assert.deepEqual(v.abgeleitet.map((a) => a.fassung), [DOSSIER]);
  assert.ok(v.sperrpfade_gezielt.some((p) => 'genau' in p && p.genau === '/feed.xml'));
});

test('Sperre von Fassung 2 macht Fassung 1 zur aktuellen zulässigen Fassung', () => {
  const plan = erstellePlan(paket, { format: 'denkgut-a0/sperrstand/v1', sperren: [{ id: 's', art: 'gezielt', fassung: F2, pfade: [{ praefix: '/publikationen/standmitteilung-test/f2/' }], seit: 'x', grund: 't' }] });
  assert.equal(plan.aktuell.get('werk-standmitteilung')?.id, F1);
  assert.equal(plan.sammlungen.length, 1);
});

// Wertet den erzeugten Regeltext selbst aus (nur die Bausteine, die wir erzeugen),
// damit Simulation und Cloudflare-Ausdruck nachweislich dieselbe Semantik haben.
function werteAus(ausdruck: string, host: string, roh: string): boolean {
  const m = /^\(http\.host eq "([^"]+)" and (?:not \(http\.request\.uri\.path eq "([^"]+)"\)|\((.*)\))\)$/.exec(ausdruck);
  assert.ok(m, 'unbekannte Ausdrucksform: ' + ausdruck.slice(0, 80));
  if (m[1] !== host) return false;
  const dekodiert = normalisierePfad(roh);
  const kodiert = zonenNormalisierung(roh).toLowerCase();
  if (m[2]) return zonenNormalisierung(roh) !== m[2];
  return m[3].split(' or ').some((t) => {
    let x = /^starts_with\(lower\(url_decode\(http\.request\.uri\.path\)\), "([^"]+)"\)$/.exec(t);
    if (x) return dekodiert.startsWith(x[1]);
    x = /^lower\(url_decode\(http\.request\.uri\.path\)\) eq "([^"]+)"$/.exec(t);
    if (x) return dekodiert === x[1];
    x = /^lower\(http\.request\.uri\.path\) contains "([^"]+)"$/.exec(t);
    if (x) return kodiert.includes(x[1]);
    throw new Error('unbekannter Baustein: ' + t);
  });
}

test('Simulation und erzeugter Cloudflare-Ausdruck entscheiden gleich, auch bei kodierten Trennzeichen', () => {
  const pfade = [{ praefix: P }, { praefix: '/dossiers/vorsorge-test/f1/' }, { genau: '/feed.xml' }];
  const a = cloudflareAusdruck('t.example', pfade);
  const sperre: Sperre = { id: 's', art: 'gezielt', fassung: F1, pfade, seit: 'x', grund: 't' };
  const proben = [
    P, P.slice(0, -1), P + 'index.html', P.toUpperCase(), '/publikationen/standmitteilung-test%2Ff1/', '/publikationen/standmitteilung-test%5cf1/',
    '/publikationen/standmitteilung-test\\f1/', '/publikationen/x/%2e%2e/standmitteilung-test/f1/', '/publikationen%2Fstandmitteilung-test/f1/',
    '/publikationen/standmitteilung-test/f1%2findex.html', '/publikationen/standmitteilung-test/%66%31/', '/feed.xml', '/feed.xml/', '/FEED.XML',
    '/publikationen/standmitteilung-test/f2/', '/publikationen/standmitteilung-test/f10/', '/', '/ueber/', '/publikationen/standmitteilung-test/f%252f1/',
  ];
  for (const roh of proben) {
    assert.equal(anfrageGesperrt(roh, [sperre]) !== null, werteAus(a, 't.example', roh), `abweichend: ${roh}`);
  }
  for (const roh of proben.slice(0, 14)) assert.ok(anfrageGesperrt(roh, [sperre]), `nicht gesperrt: ${roh}`);
  for (const roh of ['/publikationen/standmitteilung-test/f2/', '/publikationen/standmitteilung-test/f10/', '/', '/ueber/']) assert.equal(anfrageGesperrt(roh, [sperre]), null, roh);
  // Gesamtsperre: alles außer der Standdatei
  const g = cloudflareGesamtAusdruck('t.example');
  const gs: Sperre = { id: 'g', art: 'gesamt', pfade: [], seit: 'x', grund: 't' };
  for (const roh of ['/', P, '/denkgut-stand.txt', '/DENKGUT-STAND.TXT', '/x/../denkgut-stand.txt', '/%64enkgut-stand.txt', '/denkgut%2dstand.txt', '/denkgut-stand.txt/']) {
    assert.equal(anfrageGesperrt(roh, [gs]) !== null, werteAus(g, 't.example', roh), roh);
  }
  assert.equal(anfrageGesperrt('/denkgut-stand.txt', [gs]), null);
  // Nur genau diese Schreibweise ist ausgenommen; großgeschrieben träfe sie sonst die 404-Seite
  assert.ok(anfrageGesperrt('/DENKGUT-STAND.TXT', [gs]));
  assert.match(g, /and not \(http\.request\.uri\.path eq "\/denkgut-stand\.txt"\)\)$/, 'Ausnahme geklammert');
});

test('Adressbuch: frühere Adressen (alter Slug, entferntes Dossier) bleiben im Verzeichnis sperrbar', () => {
  const alt: Paket = structuredClone(paket);
  alt.sammlungen[0].slug = 'vorsorge-alt';
  let { buch } = adressbuchErgaenzen(leeresAdressbuch(), alt);
  const r = adressbuchErgaenzen(buch, paket);
  buch = r.buch;
  assert.deepEqual(r.neu, [`${F1} → /dossiers/vorsorge-test/f1/`, `${DOSSIER} → /dossiers/vorsorge-test/f1/`]);
  const plan = erstellePlan(paket, { format: 'denkgut-a0/sperrstand/v1', sperren: [] }, buch);
  const v = plan.verzeichnis.find((x) => x.fassung === F1)!;
  assert.deepEqual(v.frueher, ['/dossiers/vorsorge-alt/f1/']);
  assert.ok(v.sperrpfade_gezielt.some((p) => 'praefix' in p && p.praefix === '/dossiers/vorsorge-alt/f1/'));
  // Aus dem Paket entfernte Fassung bleibt als „entfernt“ sperrbar
  const ohne: Paket = structuredClone(paket);
  ohne.sammlungen = [];
  const p2 = erstellePlan(ohne, { format: 'denkgut-a0/sperrstand/v1', sperren: [] }, buch);
  const e = p2.verzeichnis.find((x) => x.fassung === DOSSIER)!;
  assert.equal(e.art, 'entfernt');
  assert.deepEqual(e.frueher, ['/dossiers/vorsorge-alt/f1/', '/dossiers/vorsorge-test/f1/']);
  assert.ok(p2.verzeichnis.find((x) => x.fassung === F1)!.frueher.includes('/dossiers/vorsorge-test/f1/'));
});
