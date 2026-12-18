// Sperrstand laden. Die Sperre lebt unabhängig vom Mac: in A0 als simulierter
// externer Speicher (Datei) oder bei Cloudflare als WAF-Regeln. Fehlt die Quelle,
// bricht der Aufbau ab (fail closed).
import { readFileSync, existsSync } from 'node:fs';
import { SPERRFORMAT, type Sperre, type Sperrpfad, type Sperrstand } from './vertrag.ts';

export const REGEL_KENNUNG = 'denkgut-sperre';

export function quelleAusUmgebung(): string {
  return process.env.DENKGUT_SPERRSTAND ?? 'datei:.sim/extern/sperrstand.json';
}

export function pruefeSperrstand(s: unknown): Sperrstand {
  const x = s as Sperrstand;
  if (!x || x.format !== SPERRFORMAT || !Array.isArray(x.sperren)) {
    throw new Error(`Sperrstand hat nicht das Format ${SPERRFORMAT}.`);
  }
  for (const sp of x.sperren) {
    if (!sp.id || (sp.art !== 'gezielt' && sp.art !== 'gesamt') || !Array.isArray(sp.pfade)) {
      throw new Error(`Sperrstand enthält einen ungültigen Eintrag (${JSON.stringify(sp).slice(0, 80)}).`);
    }
    if (sp.art === 'gezielt' && (!sp.fassung || sp.pfade.length === 0)) {
      throw new Error(`Gezielte Sperre ${sp.id} braucht Fassung und Pfade.`);
    }
  }
  return x;
}

export function ladeSperrstandDatei(pfad: string): Sperrstand {
  if (!existsSync(pfad)) {
    throw new Error(`Sperrstand nicht erreichbar (${pfad}). Ohne Sperrstand wird nichts gebaut.`);
  }
  return pruefeSperrstand(JSON.parse(readFileSync(pfad, 'utf8')));
}

/** Synchrones Laden für den Astro-Aufbau (nur Dateiquelle). */
export function ladeSperrstandSync(quelle = quelleAusUmgebung()): Sperrstand {
  if (quelle.startsWith('datei:')) return ladeSperrstandDatei(quelle.slice(6));
  if (quelle.startsWith('json:')) return pruefeSperrstand(JSON.parse(readFileSync(quelle.slice(5), 'utf8')));
  throw new Error(`Sperrstandquelle „${quelle}“ ist hier nicht synchron lesbar. Erst mit „npm run sperrstand:abrufen“ abrufen.`);
}

/** Liest Pfade aus einem von uns erzeugten Cloudflare-Ausdruck zurück. */
export function pfadeAusAusdruck(ausdruck: string): Sperrpfad[] {
  const pfade: Sperrpfad[] = [];
  const gesehen = new Set<string>();
  for (const m of ausdruck.matchAll(/starts_with\([^,]+,\s*"([^"]+)"\)/g)) {
    if (!gesehen.has('p' + m[1])) pfade.push({ praefix: m[1] });
    gesehen.add('p' + m[1]);
  }
  for (const m of ausdruck.matchAll(/\beq\s+"([^"]+)"/g)) {
    const v = m[1];
    if (/^http|\./.test(v) && !v.startsWith('/')) continue; // Hostvergleich
    if (pfade.some((p) => 'praefix' in p && p.praefix.replace(/\/$/, '') === v)) continue;
    // Varianten (mit/ohne Schrägstrich, index.html) beschreiben dieselbe Adresse.
    const kanon = v.replace(/\/index\.html$/, '/').replace(/(.)\/$/, '$1');
    if (!gesehen.has('g' + kanon)) pfade.push({ genau: v });
    gesehen.add('g' + kanon);
  }
  return pfade.filter((p) => ('genau' in p ? p.genau.startsWith('/') : true));
}

/**
 * Liest den Sperrstand aus den WAF-Regeln einer Cloudflare-Zone.
 * Nicht im Versuch gegen einen echten Anbieter erprobt (extern offen).
 */
export async function ladeSperrstandCloudflare(): Promise<Sperrstand> {
  const zone = process.env.CF_ZONE_ID;
  const token = process.env.CF_API_TOKEN_SPERRE_LESEN ?? process.env.CF_API_TOKEN;
  if (!zone || !token) throw new Error('CF_ZONE_ID und ein lesendes API-Token fehlen. Ohne Sperrstand wird nichts gebaut.');
  const url = `https://api.cloudflare.com/client/v4/zones/${zone}/rulesets/phases/http_request_firewall_custom/entrypoint`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  // Noch kein Einstiegsregelsatz → keine Regeln. Nur bei genau dieser Fehlermeldung (extern offen).
  if (r.status === 404) {
    const t = await r.text();
    if (/entrypoint/i.test(t)) return pruefeSperrstand({ format: SPERRFORMAT, sperren: [] });
    throw new Error(`Cloudflare antwortet mit 404 (${t.slice(0, 120)}). Ohne Sperrstand wird nichts gebaut.`);
  }
  if (!r.ok) throw new Error(`Cloudflare antwortet mit ${r.status}. Ohne Sperrstand wird nichts gebaut.`);
  const body = (await r.json()) as { result?: { rules?: { description?: string; expression: string; enabled?: boolean; action: string }[] } };
  const sperren: Sperre[] = [];
  for (const regel of body.result?.rules ?? []) {
    const d = regel.description ?? '';
    if (!d.startsWith(REGEL_KENNUNG) || regel.action !== 'block') continue;
    // Beschreibung: denkgut-sperre|<id>|<art>|<fassung>|<seit>
    const [, id, art, fassung, seit] = d.split('|');
    if (regel.enabled === false) continue;
    sperren.push({
      id,
      art: art === 'gesamt' ? 'gesamt' : 'gezielt',
      fassung: fassung || undefined,
      pfade: art === 'gesamt' ? [] : pfadeAusAusdruck(regel.expression),
      seit,
      grund: 'aus Cloudflare-Regel gelesen',
    });
  }
  return pruefeSperrstand({ format: SPERRFORMAT, sperren });
}
