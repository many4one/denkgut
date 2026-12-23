import { ladePaket, paketPfad } from '../src/lib/laden.ts';
import { pruefePaket, berichtText } from '../src/lib/pruefung.ts';
const { paket, ordner } = ladePaket(process.argv[2] ? process.argv[2] : paketPfad());
const e = pruefePaket(paket, ordner);
console.log(berichtText(e));
process.exit(e.ok ? 0 : 1);
