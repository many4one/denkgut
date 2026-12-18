// Vollständige Leseaufgabe im Browser: Desktop und schmale Breite, nur Tastatur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { arbeitskopie, skript } from './hilfen.ts';
import { starteRand } from '../scripts/lib/rand.ts';
import { starteChromium } from '../scripts/lib/werkzeuge.ts';

const NACHWEISE = process.env.DENKGUT_NACHWEISE;

test('Leseaufgabe mit Tastatur, Fußnote, Rücksprung, Suche und Übernahme', { timeout: 300_000 }, async (t) => {
  const w = arbeitskopie('oberflaeche');
  assert.equal(skript(w, 'sim', ['einrichten']).status, 0);
  const bau = skript(w, 'bauen');
  assert.equal(bau.status, 0, bau.ausgabe);
  const rand = await starteRand({ wurzel: () => join(w, 'ausgabe/site') });
  const browser = await starteChromium();
  if (NACHWEISE) mkdirSync(NACHWEISE, { recursive: true });
  try {
    for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['schmal', { width: 375, height: 740 }]] as const) {
      await t.test(name, async () => {
        const ctx = await browser.newContext({ viewport, deviceScaleFactor: NACHWEISE ? 2 : 1 });
        const page = await ctx.newPage();
        const fehler: string[] = [];
        page.on('pageerror', (e) => fehler.push(String(e)));
        page.on('request', (r) => { if (!r.url().startsWith(rand.url)) fehler.push('Externer Abruf: ' + r.url()); });
        await page.goto(rand.url + '/');
        // Startseite → Artikel nur mit Tastatur
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Zum Inhalt springen');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'inhalt');
        let gefunden = false;
        for (let i = 0; i < 40 && !gefunden; i++) {
          await page.keyboard.press('Tab');
          gefunden = (await page.evaluate(() => document.activeElement?.getAttribute('href'))) === '/publikationen/standmitteilung-test/f2/';
        }
        assert.ok(gefunden, 'Artikel per Tab erreichbar');
        // Fokus sichtbar
        const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
        assert.notEqual(outline, 'none', 'Fokus sichtbar');
        await page.keyboard.press('Enter');
        await page.waitForURL(/\/f2\/$/);
        assert.equal(await page.locator('h1').textContent(), 'Zwei Seiten, einfache Sprache (Test)');
        // Keine waagerechte Verschiebung bei schmaler Breite
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'kein waagerechtes Scrollen');
        // Fußnote 1 per Tastatur öffnen und zurückspringen
        const ref = page.locator('a.fn-ref').first();
        await ref.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/#fn-b-anregung$/);
        const note = page.locator('#fn-b-anregung');
        assert.ok(await note.isVisible());
        const text = (await note.textContent())!.replace(/\s+/g, ' ');
        for (const s of ['S. 4, Abschnitt 2.3', 'Zitat geprüft', 'Stützung nicht beurteilt', 'Unabhängige Bestätigung nicht untersucht', 'Einschränkung:']) assert.ok(text.includes(s), s);
        if (NACHWEISE) await page.screenshot({ path: join(NACHWEISE, `${name}-fussnote.png`) });
        await page.locator('#fn-b-anregung [data-ruecksprung]').focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/#fnref-b-anregung-1$/);
        assert.ok(await page.locator('#fnref-b-anregung-1').isVisible());
        if (NACHWEISE) { await page.goto(rand.url + '/publikationen/standmitteilung-test/f2/'); await page.screenshot({ path: join(NACHWEISE, `${name}-artikel.png`), fullPage: name === 'desktop' }); }
        // Phrasensuche: nur Fassung 1 und Dossier enthalten die Wortfolge
        await page.goto(rand.url + '/suche/');
        await page.locator('#suchfeld').fill('"siebzehn blaue Ordner"');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        const links = await page.locator('#suchtreffer a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
        assert.ok(links.some((h) => h?.startsWith('/publikationen/standmitteilung-test/f1/')), links.join());
        assert.ok(links.some((h) => h?.startsWith('/dossiers/vorsorge-test/f1/')), links.join());
        assert.ok(!links.some((h) => h?.startsWith('/publikationen/standmitteilung-test/f2/')), links.join());
        // Volltext ohne Anführungszeichen; Webexklusiv-Marke ist nicht durchsuchbar
        await page.locator('#suchfeld').fill('Leuchtturm');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /^1 Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        await page.locator('#suchfeld').fill('Webexklusiv');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => /^0 Treffer/.test(document.getElementById('suchstatus')!.textContent ?? ''));
        if (NACHWEISE) await page.screenshot({ path: join(NACHWEISE, `${name}-suche.png`) });
        // Übernahme enthält Nachweis mit Fassung, Adresse und Lizenz
        await page.goto(rand.url + '/publikationen/standmitteilung-test/f1/uebernahme/');
        const nachweis = await page.locator('#nachweis').inputValue();
        assert.match(nachweis, /Fassung 1 vom 4\. Mai 2026/);
        assert.match(nachweis, /publikationen\/standmitteilung-test\/f1\//);
        assert.match(nachweis, /CC BY 4\.0/);
        // Dunkle Ansicht schaltbar
        await page.goto(rand.url + '/publikationen/standmitteilung-test/f1/');
        await page.locator('[data-ansicht-wechsel]').click();
        assert.equal(await page.evaluate(() => document.documentElement.dataset.ansicht), 'dunkel');
        assert.deepEqual(fehler, []);
        await ctx.close();
      });
    }
  } finally {
    await browser.close();
    rand.server.close();
  }
});
