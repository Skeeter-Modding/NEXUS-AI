import {
  AIProvider,
  ChatMessage,
  ChatCompletionResponse,
  EmbeddingResponse,
  TokenUsage,
} from '../../../types/index.js';

export interface ProviderConfig {
  apiKey: string;
  baseUrl?: string;
  timeout?: number;
  maxRetries?: number;
}

export interface CompletionOptions {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stop?: string[];
  stream?: boolean;
}

export interface StreamChunk {
  id: string;
  delta: {
    content?: string;
    role?: string;
  };
  finishReason?: string;
}

/**
 * Base class for AI providers
 */
export abstract class BaseAIProvider {
  protected readonly provider: AIProvider;
  protected readonly config: ProviderConfig;
  protected readonly models: Map<string, ModelInfo> = new Map();

  constructor(provider: AIProvider, config: ProviderConfig) {
    this.provider = provider;
    this.config = {
      timeout: 120000,
      maxRetries: 3,
      ...config,
    };
  }

  /**
   * Get provider name
   */
  getProvider(): AIProvider {
    return this.provider;
  }

  /**
   * Check if provider is configured
   */
  isConfigured(): boolean {
    return !!this.config.apiKey;
  }

  /**
   * Get available models
   */
  getAvailableModels(): ModelInfo[] {
    return Array.from(this.models.values());
  }

  /**
   * Check if a model is available
   */
  hasModel(modelId: string): boolean {
    return this.models.has(modelId);
  }

  /**
   * Get model info
   */
  getModelInfo(modelId: string): ModelInfo | undefined {
    return this.models.get(modelId);
  }

  /**
   * Create chat completion
   */
  abstract createCompletion(options: CompletionOptions): Promise<ChatCompletionResponse>;

  /**
   * Create streaming chat completion
   */
  abstract createCompletionStream(
    options: CompletionOptions
  ): AsyncGenerator<StreamChunk, void, unknown>;

  /**
   * Create embeddings
   */
  abstract createEmbeddings(
    input: string | string[],
    model?: string
  ): Promise<EmbeddingResponse>;

  /**
   * Estimate token count
   */
  abstract estimateTokens(text: string): number;

  /**
   * Calculate cost for usage
   */
  calculateCost(model: string, usage: TokenUsage): number {
    const modelInfo = this.models.get(model);
    if (!modelInfo?.pricing) return 0;

    const promptCost = (usage.promptTokens / 1000) * modelInfo.pricing.promptPer1k;
    const completionCost = (usage.completionTokens / 1000) * modelInfo.pricing.completionPer1k;

    return promptCost + completionCost;
  }

  /**
   * Retry with exponential backoff
   */
  protected async withRetry<T>(
    operation: () => Promise<T>,
    maxRetries: number = this.config.maxRetries!
  ): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Don't retry on certain errors
        if (this.shouldNotRetry(lastError)) {
          throw lastError;
        }

        if (attempt < maxRetries) {
          const delay = Math.pow(2, attempt) * 1000;
          await this.sleep(delay);
        }
      }
    }

    throw lastError;
  }

  /**
   * Check if error should not be retried
   */
  protected shouldNotRetry(error: Error): boolean {
    const noRetryPatterns = [
      'invalid_api_key',
      'authentication',
      'authorization',
      'invalid_request',
      'model_not_found',
      'context_length_exceeded',
      'content_policy',
    ];

    const message = error.message.toLowerCase();
    return noRetryPatterns.some(pattern => message.includes(pattern));
  }

  /**
   * Sleep helper
   */
  protected sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: AIProvider;
  type: 'chat' | 'completion' | 'embedding';
  contextWindow: number;
  maxOutputTokens?: number;
  pricing?: {
    promptPer1k: number;
    completionPer1k: number;
  };
  capabilities?: {
    vision?: boolean;
    functionCalling?: boolean;
    streaming?: boolean;
  };
}
