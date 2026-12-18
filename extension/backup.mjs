import {normalizeSearchPreferences} from "./search.mjs";
import {mergeJobs, normalizeProfile} from "./model.mjs";

const format = "job-apply-assistant/backup-v1";
export const maxBackupSize = 45_000_000;
const encoder = new TextEncoder();

function base64(bytes) {
  let result = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    result += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(result);
}

function bytes(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

async function backupKey(passphrase, salt) {
  if (typeof passphrase !== "string" || passphrase.length < 10 || passphrase.length > 128) {
    throw new Error("Choose a backup passphrase between 10 and 128 characters.");
  }
  const key = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256"}, key,
    {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}

export async function encryptBackup({jobs, profile, resume, searchPreferences, copies}, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(passphrase, salt);
  const plaintext = encoder.encode(JSON.stringify({jobs, searchPreferences, copies, profile: normalizeProfile(profile), resume: resume ?? null}));
  const encrypted = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, plaintext);
  return JSON.stringify({format, salt: base64(salt), iv: base64(iv), ciphertext: base64(new Uint8Array(encrypted))});
}

export async function decryptBackup(source, passphrase) {
  if (typeof source !== "string" || source.length > maxBackupSize) throw new Error("That backup is too large or missing.");
  try {
    const {format: version, salt: rawSalt, iv: rawIv, ciphertext: rawCipher} = JSON.parse(source);
    const salt = bytes(rawSalt);
    const iv = bytes(rawIv);
    if (version !== format || salt.length !== 16 || iv.length !== 12 || typeof rawCipher !== "string") throw new Error();
    const key = await backupKey(passphrase, salt);
    const plaintext = await crypto.subtle.decrypt({name: "AES-GCM", iv}, key, bytes(rawCipher));
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error("Backup could not be opened. Check the passphrase and file.");
  }
}

export function validateResume(resume) {
  if (typeof resume?.name !== "string" || !/\.pdf$/i.test(resume.name) ||
      typeof resume.data !== "string" || resume.data.length % 4 !== 0 || resume.data.length > 4 * 1024 * 1024 ||
      !/^[a-z\d+/]+={0,2}$/i.test(resume.data) || !atob(resume.data.slice(0, 8)).startsWith("%PDF-")) {
    throw new Error("Choose a valid PDF résumé of 3 MB or less.");
  }
  return {name: resume.name.slice(0, -4).slice(0, 176) + ".pdf", data: resume.data};
}

export function restoreBackup(current, snapshot) {
  if (!Array.isArray(snapshot?.jobs) || !snapshot.profile || typeof snapshot.profile !== "object" || Array.isArray(snapshot.profile)) {
    throw new Error("That backup does not contain a tracker profile and history.");
  }
  const resume = snapshot.resume == null ? null : validateResume(snapshot.resume);
  // A restored job is already known to this profile. Keep its history without re-launching it from a feed.
  const incoming = snapshot.jobs.map(job => ({...job, scheduled: false, launched: true}));
  const {jobs, added, duplicates} = mergeJobs(current.jobs, incoming);
  const profile = normalizeProfile(snapshot.profile);
  if (current.profile) {
    for (const [field, value] of Object.entries(normalizeProfile(current.profile))) {
      if (value) profile[field] = value;
    }
  }
  const search = snapshot.searchPreferences && !current.searchPreferences
    ? {searchPreferences: normalizeSearchPreferences(snapshot.searchPreferences), searchRevision: crypto.randomUUID()} : {};
  const variants = [...(current.copies ?? [])];
  if (Array.isArray(snapshot.copies)) for (const row of snapshot.copies.slice(0,4)) {
    if (typeof row?.label !== "string" || variants.some(saved=>saved.label===row.label)) continue;
    if (variants.length>=4) throw Error("Restoring would exceed four saved copies. Review your existing PDFs first.");
    variants.push({id:crypto.randomUUID(),label:row.label.slice(0,60),resume:validateResume(row.resume),
      terms:Array.isArray(row.terms) ? row.terms.filter(s=>typeof s==="string").slice(0,6000) : []});
  }
  return {values: {jobs, profile, ...search, ...(variants.length ? {copies:variants}:{}), ...(resume && !current.resume ? {resume} : {})}, added, duplicates};
}
