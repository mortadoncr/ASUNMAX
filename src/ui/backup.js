// Sauvegarde des profils et du bilan. Dans l'appli iPhone, une copie est aussi écrite dans un fichier de l'appli.
const KEYS = ['poker-ia-table', 'poker-ia-bilan'];
const native = () => globalThis.webkit?.messageHandlers?.sauver;
export const dump = () => JSON.stringify({ app: 'poker-ia-table', version: 1, date: new Date().toISOString(), data: Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v)) });
export function restore(json, { onlyMissing = false } = {}) {
  const x = typeof json === 'string' ? JSON.parse(json) : json; if (x?.app !== 'poker-ia-table' || !x.data) throw new Error('Ce fichier n\'est pas une sauvegarde de l\'appli.');
  let n = 0; for (const k of KEYS) if (typeof x.data[k] === 'string' && !(onlyMissing && localStorage.getItem(k))) { JSON.parse(x.data[k]); localStorage.setItem(k, x.data[k]); n++; }
  return n;
}
try { if (globalThis.__sauvegarde) restore(globalThis.__sauvegarde, { onlyMissing: true }); } catch {}
export const autosave = () => { try { native()?.postMessage({ json: dump() }); } catch {} };
export function saveFile() {
  if (native()) return native().postMessage({ json: dump(), partager: true });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([dump()], { type: 'application/json' })); a.download = 'poker-sauvegarde.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
