import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const ivLength = 12;

export class CredentialsEncryptionConfigurationError extends Error {
    constructor() {
        super("POLYMARKET_CREDENTIALS_ENCRYPTION_KEY must be configured as a base64 encoded 32-byte key.");
        this.name = "CredentialsEncryptionConfigurationError";
    }
}

function getEncryptionKey() {
    const encodedKey = process.env.POLYMARKET_CREDENTIALS_ENCRYPTION_KEY;
    if (!encodedKey) throw new CredentialsEncryptionConfigurationError();

    const key = Buffer.from(encodedKey, "base64");
    if (key.length !== 32) throw new CredentialsEncryptionConfigurationError();
    return key;
}

export function encryptPolymarketCredential(value: string) {
    const iv = randomBytes(ivLength);
    const cipher = createCipheriv(algorithm, getEncryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return ["v1", iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptPolymarketCredential(encryptedValue: string) {
    const [version, encodedIv, encodedAuthTag, encodedCiphertext, ...extra] = encryptedValue.split(":");
    if (version !== "v1" || !encodedIv || !encodedAuthTag || encodedCiphertext === undefined || extra.length) {
        throw new Error("Invalid encrypted Polymarket credential format.");
    }

    const iv = Buffer.from(encodedIv, "base64");
    const authTag = Buffer.from(encodedAuthTag, "base64");
    if (iv.length !== ivLength || authTag.length !== 16) {
        throw new Error("Invalid encrypted Polymarket credential format.");
    }

    const decipher = createDecipheriv(algorithm, getEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([
        decipher.update(Buffer.from(encodedCiphertext, "base64")),
        decipher.final(),
    ]).toString("utf8");
}
