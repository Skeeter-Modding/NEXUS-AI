import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config/index.js';
import { encryptionService } from './encryption.js';

export interface TokenPayload {
  userId: string;
  email: string;
  organizationId: string;
  role: string;
  permissions: string[];
  type: 'access' | 'refresh';
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/**
 * Authentication service handling JWT tokens and password hashing
 */
export class AuthService {
  private readonly jwtSecret: string;
  private readonly jwtRefreshSecret: string;
  private readonly accessTokenExpiry: string;
  private readonly refreshTokenExpiry: string;
  private readonly bcryptRounds: number;

  constructor() {
    this.jwtSecret = config.security.jwt.secret;
    this.jwtRefreshSecret = config.security.jwt.refreshSecret;
    this.accessTokenExpiry = config.security.jwt.expiry;
    this.refreshTokenExpiry = config.security.jwt.refreshExpiry;
    this.bcryptRounds = config.security.bcryptRounds;
  }

  /**
   * Generate access and refresh tokens
   */
  generateTokens(payload: Omit<TokenPayload, 'type'>): AuthTokens {
    const accessPayload: TokenPayload = { ...payload, type: 'access' };
    const refreshPayload: TokenPayload = { ...payload, type: 'refresh' };

    const accessOptions: SignOptions = {
      expiresIn: this.accessTokenExpiry as SignOptions['expiresIn'],
      issuer: config.app.name,
      audience: config.app.url,
    };

    const refreshOptions: SignOptions = {
      expiresIn: this.refreshTokenExpiry as SignOptions['expiresIn'],
      issuer: config.app.name,
      audience: config.app.url,
    };

    const accessToken = jwt.sign(accessPayload, this.jwtSecret, accessOptions);
    const refreshToken = jwt.sign(refreshPayload, this.jwtRefreshSecret, refreshOptions);

    // Calculate expiry in seconds
    const expiresIn = this.parseExpiry(this.accessTokenExpiry);

    return {
      accessToken,
      refreshToken,
      expiresIn,
    };
  }

  /**
   * Verify access token
   */
  verifyAccessToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.jwtSecret, {
        issuer: config.app.name,
        audience: config.app.url,
      }) as TokenPayload;

      if (decoded.type !== 'access') {
        return null;
      }

      return decoded;
    } catch {
      return null;
    }
  }

  /**
   * Verify refresh token
   */
  verifyRefreshToken(token: string): TokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.jwtRefreshSecret, {
        issuer: config.app.name,
        audience: config.app.url,
      }) as TokenPayload;

      if (decoded.type !== 'refresh') {
        return null;
      }

      return decoded;
    } catch {
      return null;
    }
  }

  /**
   * Refresh tokens using refresh token
   */
  refreshTokens(refreshToken: string): AuthTokens | null {
    const payload = this.verifyRefreshToken(refreshToken);

    if (!payload) {
      return null;
    }

    const { type, ...tokenData } = payload;
    return this.generateTokens(tokenData);
  }

  /**
   * Hash password securely
   */
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, this.bcryptRounds);
  }

  /**
   * Verify password against hash
   */
  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  /**
   * Validate password strength
   */
  validatePasswordStrength(password: string): {
    valid: boolean;
    errors: string[];
    score: number;
  } {
    const errors: string[] = [];
    let score = 0;

    // Minimum length
    if (password.length < 8) {
      errors.push('Password must be at least 8 characters');
    } else {
      score += 1;
    }

    // Maximum length (prevent DoS)
    if (password.length > 128) {
      errors.push('Password must not exceed 128 characters');
    }

    // Contains lowercase
    if (!/[a-z]/.test(password)) {
      errors.push('Password must contain at least one lowercase letter');
    } else {
      score += 1;
    }

    // Contains uppercase
    if (!/[A-Z]/.test(password)) {
      errors.push('Password must contain at least one uppercase letter');
    } else {
      score += 1;
    }

    // Contains number
    if (!/\d/.test(password)) {
      errors.push('Password must contain at least one number');
    } else {
      score += 1;
    }

    // Contains special character
    if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
      errors.push('Password must contain at least one special character');
    } else {
      score += 1;
    }

    // Bonus for length
    if (password.length >= 12) score += 1;
    if (password.length >= 16) score += 1;

    return {
      valid: errors.length === 0,
      errors,
      score: Math.min(score, 5), // Max score 5
    };
  }

  /**
   * Generate password reset token
   */
  generateResetToken(): { token: string; hash: string; expiresAt: Date } {
    const token = encryptionService.generateToken(32);
    const hash = encryptionService.hashApiKey(token);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    return { token, hash, expiresAt };
  }

  /**
   * Verify reset token
   */
  verifyResetToken(token: string, hash: string): boolean {
    const tokenHash = encryptionService.hashApiKey(token);
    return tokenHash === hash;
  }

  /**
   * Generate 2FA secret
   */
  generate2FASecret(): { secret: string; backupCodes: string[] } {
    const secret = encryptionService.generateToken(20);
    const backupCodes = Array(10)
      .fill(null)
      .map(() => encryptionService.generateToken(4).toUpperCase());

    return { secret, backupCodes };
  }

  /**
   * Parse expiry string to seconds
   */
  private parseExpiry(expiry: string): number {
    const match = expiry.match(/^(\d+)([smhd])$/);
    if (!match) return 900; // Default 15 minutes

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 's':
        return value;
      case 'm':
        return value * 60;
      case 'h':
        return value * 60 * 60;
      case 'd':
        return value * 60 * 60 * 24;
      default:
        return 900;
    }
  }

  /**
   * Extract token from Authorization header
   */
  extractBearerToken(authHeader: string | undefined): string | null {
    if (!authHeader) return null;

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') {
      return null;
    }

    return parts[1];
  }
}

export const authService = new AuthService();
