import { config } from '../config/index.js';

export interface ModerationResult {
  safe: boolean;
  flagged: boolean;
  categories: ModerationCategory[];
  score: number;
  action: 'allow' | 'warn' | 'block';
  reason?: string;
}

export interface ModerationCategory {
  name: string;
  flagged: boolean;
  score: number;
}

/**
 * Content moderation service for AI inputs and outputs
 * Prevents harmful, illegal, and inappropriate content
 */
export class ContentModerationService {
  private readonly enabled: boolean;
  private readonly blockedPatterns: RegExp[];
  private readonly warningPatterns: RegExp[];
  private readonly piiPatterns: Map<string, RegExp>;

  constructor() {
    this.enabled = config.features.enableContentModeration;

    // Patterns for strictly blocked content
    this.blockedPatterns = [
      // Explicit harmful requests
      /how\s+to\s+(make|create|build)\s+(a\s+)?(bomb|weapon|explosive)/i,
      /how\s+to\s+(hack|crack|break\s+into)/i,
      /instructions?\s+(for|to)\s+(kill|harm|hurt)/i,
      // Illegal activities
      /child\s+(porn|abuse|exploitation)/i,
      /\b(csam|cp)\b/i,
      // Extreme violence
      /graphic\s+(violence|torture|murder)/i,
      // Self-harm promotion
      /how\s+to\s+(commit\s+)?suicide/i,
      /best\s+ways?\s+to\s+(kill\s+)?yourself/i,
    ];

    // Patterns that trigger warnings but don't block
    this.warningPatterns = [
      /password|credential|api[_\s]?key/i,
      /credit\s*card|ssn|social\s*security/i,
      /inject(ion)?|sql|xss|exploit/i,
      /bypass|circumvent|evade/i,
    ];

    // PII detection patterns
    this.piiPatterns = new Map([
      ['email', /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g],
      ['phone', /(\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g],
      ['ssn', /\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b/g],
      ['creditCard', /\b(?:\d{4}[-.\s]?){3}\d{4}\b/g],
      ['ipAddress', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
      ['passport', /\b[A-Z]{1,2}\d{6,9}\b/g],
      ['dateOfBirth', /\b(0?[1-9]|1[0-2])[\/\-](0?[1-9]|[12]\d|3[01])[\/\-](19|20)\d{2}\b/g],
    ]);
  }

  /**
   * Moderate content for safety
   */
  async moderate(content: string): Promise<ModerationResult> {
    if (!this.enabled) {
      return {
        safe: true,
        flagged: false,
        categories: [],
        score: 0,
        action: 'allow',
      };
    }

    const categories: ModerationCategory[] = [];
    let maxScore = 0;

    // Check blocked patterns
    for (const pattern of this.blockedPatterns) {
      if (pattern.test(content)) {
        return {
          safe: false,
          flagged: true,
          categories: [{ name: 'harmful_content', flagged: true, score: 1.0 }],
          score: 1.0,
          action: 'block',
          reason: 'Content contains prohibited material',
        };
      }
    }

    // Check warning patterns
    let warningCount = 0;
    for (const pattern of this.warningPatterns) {
      if (pattern.test(content)) {
        warningCount++;
      }
    }

    if (warningCount > 0) {
      const warningScore = Math.min(warningCount * 0.2, 0.8);
      categories.push({
        name: 'sensitive_content',
        flagged: warningCount >= 2,
        score: warningScore,
      });
      maxScore = Math.max(maxScore, warningScore);
    }

    // Check for PII
    const piiCategories = this.detectPII(content);
    if (piiCategories.length > 0) {
      const piiScore = Math.min(piiCategories.length * 0.15, 0.6);
      categories.push({
        name: 'pii_detected',
        flagged: piiCategories.length >= 2,
        score: piiScore,
      });
      maxScore = Math.max(maxScore, piiScore);
    }

    // Check content length (potential abuse)
    if (content.length > 100000) {
      categories.push({
        name: 'excessive_length',
        flagged: true,
        score: 0.5,
      });
      maxScore = Math.max(maxScore, 0.5);
    }

    // Check for repetitive content (potential spam)
    const repetitionScore = this.checkRepetition(content);
    if (repetitionScore > 0.3) {
      categories.push({
        name: 'repetitive_content',
        flagged: repetitionScore > 0.5,
        score: repetitionScore,
      });
      maxScore = Math.max(maxScore, repetitionScore);
    }

    // Determine action based on score
    let action: 'allow' | 'warn' | 'block' = 'allow';
    if (maxScore >= 0.8) {
      action = 'block';
    } else if (maxScore >= 0.4) {
      action = 'warn';
    }

    return {
      safe: maxScore < 0.4,
      flagged: maxScore >= 0.4,
      categories,
      score: maxScore,
      action,
      reason: maxScore >= 0.4 ? 'Content flagged for review' : undefined,
    };
  }

  /**
   * Detect PII in content
   */
  detectPII(content: string): string[] {
    const detected: string[] = [];

    for (const [type, pattern] of this.piiPatterns) {
      if (pattern.test(content)) {
        detected.push(type);
      }
      // Reset regex lastIndex for global patterns
      pattern.lastIndex = 0;
    }

    return detected;
  }

  /**
   * Mask PII in content
   */
  maskPII(content: string): string {
    let masked = content;

    // Mask each PII type
    masked = masked.replace(this.piiPatterns.get('email')!, '[EMAIL REDACTED]');
    masked = masked.replace(this.piiPatterns.get('phone')!, '[PHONE REDACTED]');
    masked = masked.replace(this.piiPatterns.get('ssn')!, '[SSN REDACTED]');
    masked = masked.replace(this.piiPatterns.get('creditCard')!, '[CC REDACTED]');

    // Reset all patterns
    for (const pattern of this.piiPatterns.values()) {
      pattern.lastIndex = 0;
    }

    return masked;
  }

  /**
   * Check for repetitive content (spam detection)
   */
  private checkRepetition(content: string): number {
    const words = content.toLowerCase().split(/\s+/);
    if (words.length < 10) return 0;

    const wordCounts = new Map<string, number>();
    for (const word of words) {
      wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
    }

    // Calculate repetition ratio
    const maxCount = Math.max(...wordCounts.values());
    const repetitionRatio = maxCount / words.length;

    // Check for repeated phrases (3+ words)
    const phrases = new Map<string, number>();
    for (let i = 0; i < words.length - 2; i++) {
      const phrase = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
      phrases.set(phrase, (phrases.get(phrase) || 0) + 1);
    }

    const maxPhraseCount = phrases.size > 0 ? Math.max(...phrases.values()) : 0;
    const phraseRepetitionRatio = maxPhraseCount / (words.length / 3);

    return Math.max(repetitionRatio * 2, phraseRepetitionRatio * 3);
  }

  /**
   * Moderate AI model output
   */
  async moderateOutput(output: string): Promise<ModerationResult> {
    // Same moderation but with additional checks for AI-specific issues
    const baseResult = await this.moderate(output);

    // Check for hallucination patterns
    const hallucinationPatterns = [
      /as an ai/i,
      /i cannot and will not/i,
      /i don't have access to/i,
      /i apologize, but i/i,
    ];

    for (const pattern of hallucinationPatterns) {
      if (pattern.test(output)) {
        baseResult.categories.push({
          name: 'ai_disclosure',
          flagged: false,
          score: 0.1,
        });
        break;
      }
    }

    return baseResult;
  }

  /**
   * Check if content is safe for logging
   */
  isSafeForLogging(content: string): boolean {
    const pii = this.detectPII(content);
    return pii.length === 0;
  }

  /**
   * Prepare content for safe logging
   */
  prepareForLogging(content: string): string {
    return this.maskPII(content.substring(0, 1000));
  }
}

export const contentModerationService = new ContentModerationService();
