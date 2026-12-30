import xss, { IFilterXSSOptions } from 'xss';
import validator from 'validator';

/**
 * Input sanitization service
 * Prevents XSS, SQL injection, and other injection attacks
 */
export class SanitizationService {
  private xssOptions: IFilterXSSOptions;

  constructor() {
    this.xssOptions = {
      whiteList: {},
      stripIgnoreTag: true,
      stripIgnoreTagBody: ['script', 'style'],
    };
  }

  /**
   * Sanitize string input - removes XSS vectors
   */
  sanitizeString(input: string): string {
    if (typeof input !== 'string') return '';

    // Remove null bytes
    let sanitized = input.replace(/\0/g, '');

    // XSS sanitization
    sanitized = xss(sanitized, this.xssOptions);

    // Trim whitespace
    sanitized = sanitized.trim();

    return sanitized;
  }

  /**
   * Sanitize HTML content (allows safe HTML)
   */
  sanitizeHTML(input: string): string {
    if (typeof input !== 'string') return '';

    const safeHtmlOptions: IFilterXSSOptions = {
      whiteList: {
        a: ['href', 'title', 'target'],
        b: [],
        i: [],
        u: [],
        em: [],
        strong: [],
        p: [],
        br: [],
        ul: [],
        ol: [],
        li: [],
        blockquote: [],
        code: [],
        pre: [],
        h1: [],
        h2: [],
        h3: [],
        h4: [],
        h5: [],
        h6: [],
      },
      stripIgnoreTag: true,
      stripIgnoreTagBody: ['script', 'style'],
    };

    return xss(input, safeHtmlOptions);
  }

  /**
   * Sanitize email address
   */
  sanitizeEmail(email: string): string | null {
    if (typeof email !== 'string') return null;

    const sanitized = this.sanitizeString(email).toLowerCase();

    if (!validator.isEmail(sanitized)) {
      return null;
    }

    return validator.normalizeEmail(sanitized) || null;
  }

  /**
   * Sanitize URL
   */
  sanitizeURL(url: string): string | null {
    if (typeof url !== 'string') return null;

    const sanitized = this.sanitizeString(url);

    if (!validator.isURL(sanitized, {
      protocols: ['http', 'https'],
      require_protocol: true,
    })) {
      return null;
    }

    return sanitized;
  }

  /**
   * Sanitize filename - prevents path traversal
   */
  sanitizeFilename(filename: string): string {
    if (typeof filename !== 'string') return '';

    // Remove path components
    let sanitized = filename.replace(/^.*[\\\/]/, '');

    // Remove dangerous characters
    sanitized = sanitized.replace(/[^a-zA-Z0-9._-]/g, '_');

    // Prevent hidden files
    sanitized = sanitized.replace(/^\.+/, '');

    // Limit length
    if (sanitized.length > 255) {
      const ext = sanitized.split('.').pop() || '';
      sanitized = sanitized.substring(0, 250 - ext.length) + '.' + ext;
    }

    return sanitized || 'unnamed';
  }

  /**
   * Sanitize JSON input
   */
  sanitizeJSON(input: unknown): unknown {
    if (input === null || input === undefined) return input;
    // Raw bodies (e.g. Stripe webhooks) must never be rebuilt as plain objects.
    if (Buffer.isBuffer(input)) return input;

    if (typeof input === 'string') {
      return this.sanitizeString(input);
    }

    if (typeof input === 'number' || typeof input === 'boolean') {
      return input;
    }

    if (Array.isArray(input)) {
      return input.map(item => this.sanitizeJSON(item));
    }

    if (typeof input === 'object') {
      const sanitized: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(input)) {
        const sanitizedKey = this.sanitizeString(key);
        sanitized[sanitizedKey] = this.sanitizeJSON(value);
      }
      return sanitized;
    }

    return input;
  }

  /**
   * Sanitize SQL identifiers (table/column names)
   * IMPORTANT: Always use parameterized queries for values
   */
  sanitizeSQLIdentifier(identifier: string): string {
    if (typeof identifier !== 'string') return '';

    // Only allow alphanumeric and underscore
    return identifier.replace(/[^a-zA-Z0-9_]/g, '');
  }

  /**
   * Validate and sanitize UUID
   */
  sanitizeUUID(uuid: string): string | null {
    if (typeof uuid !== 'string') return null;

    const sanitized = uuid.trim().toLowerCase();

    if (!validator.isUUID(sanitized)) {
      return null;
    }

    return sanitized;
  }

  /**
   * Sanitize phone number
   */
  sanitizePhone(phone: string): string | null {
    if (typeof phone !== 'string') return null;

    // Remove all non-numeric except + at start
    let sanitized = phone.replace(/[^\d+]/g, '');

    // Ensure + is only at the start
    if (sanitized.includes('+') && !sanitized.startsWith('+')) {
      sanitized = sanitized.replace(/\+/g, '');
    }

    if (!validator.isMobilePhone(sanitized, 'any')) {
      return null;
    }

    return sanitized;
  }

  /**
   * Deep sanitize object for API responses
   */
  sanitizeResponse<T extends Record<string, unknown>>(
    obj: T,
    sensitiveFields: string[] = ['password', 'apiKey', 'secret', 'token', 'creditCard']
  ): T {
    const sanitized = { ...obj };

    for (const field of sensitiveFields) {
      if (field in sanitized) {
        delete sanitized[field];
      }
    }

    return sanitized;
  }

  /**
   * Check for potential injection patterns
   */
  detectInjection(input: string): { safe: boolean; threats: string[] } {
    const threats: string[] = [];

    // SQL injection patterns
    const sqlPatterns = [
      /(\%27)|(\')|(\-\-)|(\%23)|(#)/i,
      /((\%3D)|(=))[^\n]*((\%27)|(\')|(\-\-)|(\%3B)|(;))/i,
      /\w*((\%27)|(\'))((\%6F)|o|(\%4F))((\%72)|r|(\%52))/i,
      /((\%27)|(\'))union/i,
    ];

    for (const pattern of sqlPatterns) {
      if (pattern.test(input)) {
        threats.push('SQL Injection');
        break;
      }
    }

    // XSS patterns
    const xssPatterns = [
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
      /javascript:/gi,
      /on\w+\s*=/gi,
      /<iframe/gi,
      /<object/gi,
      /<embed/gi,
    ];

    for (const pattern of xssPatterns) {
      if (pattern.test(input)) {
        threats.push('XSS');
        break;
      }
    }

    // Path traversal
    if (/\.\.[\/\\]/.test(input)) {
      threats.push('Path Traversal');
    }

    // Command injection
    const cmdPatterns = [
      /[;&|`$]/,
      /\$\(/,
      /`.*`/,
    ];

    for (const pattern of cmdPatterns) {
      if (pattern.test(input)) {
        threats.push('Command Injection');
        break;
      }
    }

    return {
      safe: threats.length === 0,
      threats,
    };
  }
}

export const sanitizationService = new SanitizationService();
