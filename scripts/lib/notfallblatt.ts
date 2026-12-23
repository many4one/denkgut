// Notfallblatt für das zweite Gerät: ohne Mac und ohne Repository nutzbar.
// Enthält nur Kennungen, Titel, Adressbereiche und fertige Regelausdrücke.
interface V {
  host: string;
  erstellt: string;
  fassungen: { fassung: string; titel: string; veroeffentlicht: boolean; direkt: string[]; abgeleitet: { fassung: string; praefix: string }[]; frueher?: string[]; geteilt: { pfad: string; art: string; beschreibung: string }[]; cloudflare_gezielt: string; cloudflare_streng: string }[];
  gesamtsperre: { cloudflare: string };
}

export function notfallblatt(v: V): string {
  const z: string[] = [];
  z.push(`# Notfallblatt Denkgut A0 (fiktiver Test)`, '');
  z.push(`Stand: ${v.erstellt} · Testadresse: ${v.host}`, '');
  z.push('Dieses Blatt gehört auf das zweite Gerät, zum Beispiel in einen Passwortmanager. Es enthält keine Zugangsdaten.', '');
  z.push('## Gesamten Testauftritt sperren', '');
  z.push('Cloudflare-Dashboard → Testzone → **Security rules** → **Create rule** → **Custom rules** (oder die vorhandene Regel „denkgut-sperre|…|gesamt…“ aktivieren) → **Edit expression** → Aktion **Block** → **Deploy**. Uhrzeit des Speicherns notieren: ____ (UTC). Ausdruck:', '');
  z.push('```', v.gesamtsperre.cloudflare, '```', '');
  z.push('Die Standdatei `/denkgut-stand.txt` (nur ein Digest) bleibt ausgenommen, damit sich ein Upload auch unter Gesamtsperre klären lässt.', '');
  z.push('Beschreibung der Regel **genau so** eintragen (Kennung frei wählbar, z. B. Datum und Uhrzeit; Datum JJJJ-MM-TT):', '');
  z.push('```', 'denkgut-sperre|s-<JJJJMMTT-HHMM>|gesamt||<JJJJ-MM-TT>', '```', '');
  z.push('Ohne diese Beschreibung bricht der nächste Aufbau ab, statt die Regel zu übersehen. Die Regel nie löschen, nur später bewusst deaktivieren.', '');
  z.push('## Eine Fassung gezielt sperren', '');
  z.push('Gezielt sperrt den Adressbereich der Fassung, alle Sammlungen mit dieser Fassung und den Feed (Textauszug). „Streng“ sperrt zusätzlich Seiten, die nur Titel und Link zeigen, darunter die Startseite.', '');
  for (const f of v.fassungen) {
    z.push(`### ${f.titel}`, '', `Kennung: \`${f.fassung}\` · im letzten Aufbau veröffentlicht: ${f.veroeffentlicht ? 'ja' : 'nein'}`, '');
    z.push(`- Direkt: ${f.direkt.join(', ')}`);
    if (f.abgeleitet.length) z.push(`- Abgeleitet: ${f.abgeleitet.map((a) => `${a.praefix} (${a.fassung})`).join(', ')}`);
    if (f.frueher?.length) z.push(`- Frühere Adressen (Adressbuch, z. B. alter Slug; nach Rückrollen wieder auslieferbar): ${f.frueher.join(', ')}`);
    z.push(`- Geteilt: ${f.geteilt.map((g) => `${g.pfad} (${g.art})`).join(', ')}`, '');
    z.push('Gezielt:', '```', f.cloudflare_gezielt, '```', 'Streng:', '```', f.cloudflare_streng, '```');
    z.push('Dashboard: Security rules → Create rule → Custom rules → Edit expression → Aktion Block → Deploy. Uhrzeit notieren: ____ (UTC).', '');
    z.push('Beschreibung der Regel (genau so; Kennung und Datum ersetzen):', '```', `denkgut-sperre|s-<JJJJMMTT-HHMM>|gezielt|${f.fassung}|<JJJJ-MM-TT>`, '```', '');
  }
  z.push('## Danach', '', '1. Von außen prüfen: betroffene Adressen, PDF, Übernahme, Suchindex, Feed (siehe Anleitung, Fall B/C).', '2. Bei unklarer Reichweite: Gesamtsperre.', '3. Beim nächsten Start des Macs: `npm run bauen` liest die Sperren und baut ohne die gesperrten Inhalte.', '4. Bereinigen: Die Sperre bleibt bestehen. Die bereinigte Fassung entsteht als neue Fassung mit eigener Adresse; nach der Freigabe nur den neuen Kontrolltext akzeptieren.', '5. Nur eine irrtümliche Sperre wird aufgehoben (derselbe Inhalt erscheint wieder): Regel bewusst deaktivieren, nicht löschen. Danach den Cache der Zone leeren (Caching → Configuration → Purge Everything) und die Adresse prüfen.', '');
  return z.join('\n');
}
