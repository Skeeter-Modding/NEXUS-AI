import { config } from '../../config/index.js';
import { contentModerationService } from '../../security/contentModeration.js';
import {
  AIProvider,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
  EmbeddingRequest,
  EmbeddingResponse,
} from '../../types/index.js';
import { BaseAIProvider, ModelInfo, StreamChunk } from './providers/base.js';
import { OpenAIProvider } from './providers/openai.js';
import { AnthropicProvider } from './providers/anthropic.js';

export interface OrchestrationOptions {
  fallbackProviders?: AIProvider[];
  enableModeration?: boolean;
  enableCaching?: boolean;
  cacheTTL?: number;
  timeout?: number;
}

/**
 * AI Service Orchestrator
 * Manages multiple AI providers with fallback, load balancing, and caching
 */
export class AIOrchestrator {
  private providers: Map<AIProvider, BaseAIProvider> = new Map();
  private defaultProvider: AIProvider;
  private defaultModel: string;
  private cache: Map<string, { response: ChatCompletionResponse; expiresAt: number }> = new Map();

  constructor() {
    this.defaultProvider = config.ai.defaultProvider as AIProvider;
    this.defaultModel = config.ai.defaultModel;

    this.initializeProviders();
  }

  private initializeProviders(): void {
    // Initialize OpenAI
    if (config.ai.providers.openai.enabled) {
      this.providers.set('openai', new OpenAIProvider({
        apiKey: config.ai.providers.openai.apiKey!,
        timeout: config.ai.requestTimeout,
        maxRetries: config.ai.maxRetries,
      }));
    }

    // Initialize Anthropic
    if (config.ai.providers.anthropic.enabled) {
      this.providers.set('anthropic', new AnthropicProvider({
        apiKey: config.ai.providers.anthropic.apiKey!,
        timeout: config.ai.requestTimeout,
        maxRetries: config.ai.maxRetries,
      }));
    }

    console.log(`🤖 AI Orchestrator initialized with providers: ${Array.from(this.providers.keys()).join(', ')}`);
  }

  /**
   * Get available providers
   */
  getAvailableProviders(): AIProvider[] {
    return Array.from(this.providers.keys());
  }

  /**
   * Get all available models across providers
   */
  getAllModels(): ModelInfo[] {
    const models: ModelInfo[] = [];
    for (const provider of this.providers.values()) {
      models.push(...provider.getAvailableModels());
    }
    return models;
  }

  /**
   * Get model by ID
   */
  getModel(modelId: string): { provider: AIProvider; model: ModelInfo } | null {
    for (const [providerName, provider] of this.providers) {
      const model = provider.getModelInfo(modelId);
      if (model) {
        return { provider: providerName, model };
      }
    }
    return null;
  }

  /**
   * Create chat completion with orchestration
   */
  async createCompletion(
    request: ChatCompletionRequest,
    options: OrchestrationOptions = {}
  ): Promise<ChatCompletionResponse> {
    const {
      fallbackProviders = [],
      enableModeration = config.features.enableContentModeration,
      enableCaching = false,
      cacheTTL = 300000, // 5 minutes
    } = options;

    // Content moderation on input
    if (enableModeration) {
      const userMessages = request.messages.filter(m => m.role === 'user');
      for (const msg of userMessages) {
        const moderation = await contentModerationService.moderate(msg.content);
        if (moderation.action === 'block') {
          throw new Error(`Content blocked: ${moderation.reason}`);
        }
      }
    }

    // Check cache
    if (enableCaching) {
      const cacheKey = this.generateCacheKey(request);
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.response, id: `cached_${cached.response.id}` };
      }
    }

    // Determine provider and model
    const provider = request.provider || this.defaultProvider;
    const model = request.model || this.defaultModel;

    // Get provider instance
    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} is not available`);
    }

    // Try primary provider
    try {
      const response = await providerInstance.createCompletion({
        model,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: request.maxTokens,
      });

      // Content moderation on output
      if (enableModeration) {
        const moderation = await contentModerationService.moderateOutput(response.message.content);
        if (moderation.action === 'block') {
          throw new Error('Response content was blocked by moderation');
        }
      }

      // Cache response
      if (enableCaching) {
        const cacheKey = this.generateCacheKey(request);
        this.cache.set(cacheKey, {
          response,
          expiresAt: Date.now() + cacheTTL,
        });
      }

      return response;
    } catch (error) {
      // Try fallback providers
      for (const fallbackProvider of fallbackProviders) {
        const fallbackInstance = this.providers.get(fallbackProvider);
        if (!fallbackInstance) continue;

        try {
          console.log(`Falling back to provider: ${fallbackProvider}`);

          // Find equivalent model on fallback provider
          const fallbackModel = this.findEquivalentModel(model, fallbackProvider);

          const response = await fallbackInstance.createCompletion({
            model: fallbackModel,
            messages: request.messages,
            temperature: request.temperature,
            maxTokens: request.maxTokens,
          });

          return response;
        } catch (fallbackError) {
          console.error(`Fallback provider ${fallbackProvider} failed:`, fallbackError);
          continue;
        }
      }

      throw error;
    }
  }

  /**
   * Create streaming chat completion
   */
  async *createCompletionStream(
    request: ChatCompletionRequest,
    options: OrchestrationOptions = {}
  ): AsyncGenerator<StreamChunk, void, unknown> {
    const { enableModeration = config.features.enableContentModeration } = options;

    // Content moderation on input
    if (enableModeration) {
      const userMessages = request.messages.filter(m => m.role === 'user');
      for (const msg of userMessages) {
        const moderation = await contentModerationService.moderate(msg.content);
        if (moderation.action === 'block') {
          throw new Error(`Content blocked: ${moderation.reason}`);
        }
      }
    }

    const provider = request.provider || this.defaultProvider;
    const model = request.model || this.defaultModel;

    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} is not available`);
    }

    yield* providerInstance.createCompletionStream({
      model,
      messages: request.messages,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      stream: true,
    });
  }

  /**
   * Create embeddings
   */
  async createEmbeddings(request: EmbeddingRequest): Promise<EmbeddingResponse> {
    const provider = request.provider || 'openai'; // Default to OpenAI for embeddings

    const providerInstance = this.providers.get(provider);
    if (!providerInstance) {
      throw new Error(`Provider ${provider} is not available`);
    }

    return providerInstance.createEmbeddings(request.input, request.model);
  }

  /**
   * Estimate token count for messages
   */
  estimateTokens(messages: ChatMessage[], provider?: AIProvider): number {
    const providerInstance = this.providers.get(provider || this.defaultProvider);
    if (!providerInstance) {
      // Fallback estimation
      const text = messages.map(m => m.content).join('\n');
      return Math.ceil(text.length / 4);
    }

    const text = messages.map(m => m.content).join('\n');
    return providerInstance.estimateTokens(text);
  }

  /**
   * Calculate cost estimate for a request
   */
  estimateCost(
    messages: ChatMessage[],
    model: string,
    estimatedOutputTokens: number = 500
  ): number {
    const modelInfo = this.getModel(model);
    if (!modelInfo || !modelInfo.model.pricing) return 0;

    const inputTokens = this.estimateTokens(messages, modelInfo.provider);
    const { pricing } = modelInfo.model;

    const inputCost = (inputTokens / 1000) * pricing.promptPer1k;
    const outputCost = (estimatedOutputTokens / 1000) * pricing.completionPer1k;

    return inputCost + outputCost;
  }

  /**
   * Find equivalent model on different provider
   */
  private findEquivalentModel(modelId: string, targetProvider: AIProvider): string {
    // Model equivalence mapping
    const equivalents: Record<string, Record<AIProvider, string>> = {
      'gpt-4-turbo-preview': {
        openai: 'gpt-4-turbo-preview',
        anthropic: 'claude-3-opus-20240229',
        cohere: 'command-r-plus',
        huggingface: 'meta-llama/Meta-Llama-3-70B',
        custom: '',
      },
      'gpt-4': {
        openai: 'gpt-4',
        anthropic: 'claude-3-sonnet-20240229',
        cohere: 'command-r',
        huggingface: 'meta-llama/Meta-Llama-3-70B',
        custom: '',
      },
      'gpt-3.5-turbo': {
        openai: 'gpt-3.5-turbo',
        anthropic: 'claude-3-haiku-20240307',
        cohere: 'command',
        huggingface: 'meta-llama/Meta-Llama-3-8B',
        custom: '',
      },
      'claude-3-opus-20240229': {
        openai: 'gpt-4-turbo-preview',
        anthropic: 'claude-3-opus-20240229',
        cohere: 'command-r-plus',
        huggingface: 'meta-llama/Meta-Llama-3-70B',
        custom: '',
      },
      'claude-3-sonnet-20240229': {
        openai: 'gpt-4',
        anthropic: 'claude-3-sonnet-20240229',
        cohere: 'command-r',
        huggingface: 'meta-llama/Meta-Llama-3-70B',
        custom: '',
      },
    };

    const mapping = equivalents[modelId];
    if (mapping && mapping[targetProvider]) {
      return mapping[targetProvider];
    }

    // Return default model for provider
    const provider = this.providers.get(targetProvider);
    if (provider) {
      const models = provider.getAvailableModels();
      if (models.length > 0) {
        return models[0].id;
      }
    }

    throw new Error(`No equivalent model found for ${modelId} on ${targetProvider}`);
  }

  /**
   * Generate cache key for request
   */
  private generateCacheKey(request: ChatCompletionRequest): string {
    const data = {
      messages: request.messages,
      model: request.model || this.defaultModel,
      temperature: request.temperature,
    };
    return Buffer.from(JSON.stringify(data)).toString('base64').slice(0, 64);
  }

  /**
   * Clear cache
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Cleanup expired cache entries
   */
  cleanupCache(): void {
    const now = Date.now();
    for (const [key, value] of this.cache.entries()) {
      if (value.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
  }
}

// Export singleton instance
export const aiOrchestrator = new AIOrchestrator();
