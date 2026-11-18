import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** AES-256-GCM para guardar o refresh token do Gmail no banco. Chave vem de TOKEN_ENCRYPTION_KEY. */
function key(secret: string) {
  if (!secret || secret.length < 16) throw new Error("TOKEN_ENCRYPTION_KEY ausente ou curta (mín. 16 caracteres)");
  return createHash("sha256").update(secret).digest();
}

export function encrypt(plain: string, secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(payload: string, secret: string) {
  const [iv, tag, data] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(secret), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}
