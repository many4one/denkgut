import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalisierePfad, pfadTrifft, anfrageGesperrt, cloudflareAusdruck, erstellePlan } from '../src/lib/adressen.ts';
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
