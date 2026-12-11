// Password-protected backup files (AES-256-GCM, key from PBKDF2-SHA256).
// Used by the weekly GitHub backup (.github/backup/backup.mjs) to lock the
// file, and by Data & backup → Import to open it. Works in browsers and Node 20+.
const ITER = 250000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => { let s = ""; new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b))); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(passphrase, salt, iter) {
  const base = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export const isEncryptedBackup = (o) => !!o && o.format === "dvrs-encrypted-backup";

export async function encryptBackup(data, passphrase, meta = {}) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt, ITER);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(data)));
  return { format: "dvrs-encrypted-backup", v: 1, kdf: "PBKDF2-SHA256", iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(ct), ...meta };
}

export async function decryptBackup(box, passphrase) {
  const key = await keyFrom(passphrase, unb64(box.salt), box.iter || ITER);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.data));
    return JSON.parse(dec.decode(pt));
  } catch {
    throw new Error("Wrong backup password (or the file is damaged).");
  }
}
