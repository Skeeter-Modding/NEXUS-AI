import crypto from 'crypto';
import { config } from '../config/index.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;

/**
 * Encryption service for sensitive data
 * Uses AES-256-GCM for authenticated encryption
 */
export class EncryptionService {
  private key: Buffer;

  constructor() {
    this.key = Buffer.from(config.security.encryption.key, 'utf8');
  }

  /**
   * Encrypt sensitive data
   */
  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, this.key, iv);

    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    // Combine IV + AuthTag + Encrypted data
    return Buffer.concat([
      iv,
      authTag,
      Buffer.from(encrypted, 'hex')
    ]).toString('base64');
  }

  /**
   * Decrypt sensitive data
   */
  decrypt(encryptedData: string): string {
    const data = Buffer.from(encryptedData, 'base64');

    const iv = data.subarray(0, IV_LENGTH);
    const authTag = data.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const encrypted = data.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, this.key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted);
    decrypted = Buffer.concat([decrypted, decipher.final()]);

    return decrypted.toString('utf8');
  }

  /**
   * Hash sensitive data (one-way, for comparison)
   */
  hash(data: string, salt?: string): { hash: string; salt: string } {
    const useSalt = salt || crypto.randomBytes(SALT_LENGTH).toString('hex');
    const hash = crypto
      .pbkdf2Sync(data, useSalt, 100000, 64, 'sha512')
      .toString('hex');
    return { hash, salt: useSalt };
  }

  /**
   * Verify hashed data
   */
  verifyHash(data: string, hash: string, salt: string): boolean {
    const { hash: newHash } = this.hash(data, salt);
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(newHash));
  }

  /**
   * Generate secure random token
   */
  generateToken(length: number = 32): string {
    return crypto.randomBytes(length).toString('hex');
  }

  /**
   * Generate API key with prefix
   */
  generateApiKey(prefix: string = 'nxai'): string {
    const key = crypto.randomBytes(24).toString('base64url');
    return `${prefix}_${key}`;
  }

  /**
   * Hash API key for storage
   */
  hashApiKey(apiKey: string): string {
    return crypto.createHash('sha256').update(apiKey).digest('hex');
  }

  /**
   * Mask sensitive data for logging
   */
  maskSensitive(data: string, visibleChars: number = 4): string {
    if (data.length <= visibleChars * 2) {
      return '*'.repeat(data.length);
    }
    const start = data.substring(0, visibleChars);
    const end = data.substring(data.length - visibleChars);
    const masked = '*'.repeat(Math.min(data.length - visibleChars * 2, 8));
    return `${start}${masked}${end}`;
  }
}

export const encryptionService = new EncryptionService();
