import OpenAI from 'openai';
import {
  BaseAIProvider,
  CompletionOptions,
  ModelInfo,
  ProviderConfig,
  StreamChunk,
} from './base.js';
import {
  ChatCompletionResponse,
  ChatMessage,
  EmbeddingResponse,
  TokenUsage,
} from '../../../types/index.js';

/**
 * OpenAI Provider Implementation
 */
export class OpenAIProvider extends BaseAIProvider {
  private client: OpenAI;

  constructor(config: ProviderConfig) {
    super('openai', config);

    this.client = new OpenAI({
      apiKey: config.apiKey,
      timeout: config.timeout,
      maxRetries: 0, // We handle retries ourselves
    });

    this.initializeModels();
  }

  private initializeModels(): void {
    const models: ModelInfo[] = [
      {
        id: 'gpt-4-turbo-preview',
        name: 'GPT-4 Turbo',
        provider: 'openai',
        type: 'chat',
        contextWindow: 128000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.01, completionPer1k: 0.03 },
        capabilities: { vision: true, functionCalling: true, streaming: true },
      },
      {
        id: 'gpt-4',
        name: 'GPT-4',
        provider: 'openai',
        type: 'chat',
        contextWindow: 8192,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.03, completionPer1k: 0.06 },
        capabilities: { functionCalling: true, streaming: true },
      },
      {
        id: 'gpt-4-32k',
        name: 'GPT-4 32K',
        provider: 'openai',
        type: 'chat',
        contextWindow: 32768,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.06, completionPer1k: 0.12 },
        capabilities: { functionCalling: true, streaming: true },
      },
      {
        id: 'gpt-3.5-turbo',
        name: 'GPT-3.5 Turbo',
        provider: 'openai',
        type: 'chat',
        contextWindow: 16385,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.0005, completionPer1k: 0.0015 },
        capabilities: { functionCalling: true, streaming: true },
      },
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        provider: 'openai',
        type: 'chat',
        contextWindow: 128000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.005, completionPer1k: 0.015 },
        capabilities: { vision: true, functionCalling: true, streaming: true },
      },
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        provider: 'openai',
        type: 'chat',
        contextWindow: 128000,
        maxOutputTokens: 16384,
        pricing: { promptPer1k: 0.00015, completionPer1k: 0.0006 },
        capabilities: { vision: true, functionCalling: true, streaming: true },
      },
      {
        id: 'text-embedding-3-small',
        name: 'Text Embedding 3 Small',
        provider: 'openai',
        type: 'embedding',
        contextWindow: 8191,
        pricing: { promptPer1k: 0.00002, completionPer1k: 0 },
      },
      {
        id: 'text-embedding-3-large',
        name: 'Text Embedding 3 Large',
        provider: 'openai',
        type: 'embedding',
        contextWindow: 8191,
        pricing: { promptPer1k: 0.00013, completionPer1k: 0 },
      },
    ];

    for (const model of models) {
      this.models.set(model.id, model);
    }
  }

  async createCompletion(options: CompletionOptions): Promise<ChatCompletionResponse> {
    const startTime = Date.now();

    const response = await this.withRetry(async () => {
      return this.client.chat.completions.create({
        model: options.model,
        messages: this.formatMessages(options.messages),
        temperature: options.temperature,
        max_tokens: options.maxTokens,
        top_p: options.topP,
        frequency_penalty: options.frequencyPenalty,
        presence_penalty: options.presencePenalty,
        stop: options.stop,
      });
    });

    const latencyMs = Date.now() - startTime;
    const choice = response.choices[0];

    const usage: TokenUsage = {
      promptTokens: response.usage?.prompt_tokens || 0,
      completionTokens: response.usage?.completion_tokens || 0,
      totalTokens: response.usage?.total_tokens || 0,
    };

    return {
      id: response.id,
      model: response.model,
      provider: 'openai',
      message: {
        role: choice.message.role as ChatMessage['role'],
        content: choice.message.content || '',
        toolCalls: choice.message.tool_calls?.map(tc => ({
          id: tc.id,
          type: tc.type,
          function: {
            name: tc.function.name,
            arguments: tc.function.arguments,
          },
        })),
      },
      usage,
      finishReason: choice.finish_reason || 'stop',
      latencyMs,
    };
  }

  async *createCompletionStream(
    options: CompletionOptions
  ): AsyncGenerator<StreamChunk, void, unknown> {
    const stream = await this.client.chat.completions.create({
      model: options.model,
      messages: this.formatMessages(options.messages),
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      top_p: options.topP,
      frequency_penalty: options.frequencyPenalty,
      presence_penalty: options.presencePenalty,
      stop: options.stop,
      stream: true,
    });

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (choice) {
        yield {
          id: chunk.id,
          delta: {
            content: choice.delta.content || undefined,
            role: choice.delta.role || undefined,
          },
          finishReason: choice.finish_reason || undefined,
        };
      }
    }
  }

  async createEmbeddings(
    input: string | string[],
    model: string = 'text-embedding-3-small'
  ): Promise<EmbeddingResponse> {
    const response = await this.withRetry(async () => {
      return this.client.embeddings.create({
        model,
        input,
      });
    });

    return {
      embeddings: response.data.map(d => d.embedding),
      model: response.model,
      usage: {
        totalTokens: response.usage.total_tokens,
      },
    };
  }

  estimateTokens(text: string): number {
    // Rough estimation: ~4 characters per token for English
    return Math.ceil(text.length / 4);
  }

  private formatMessages(
    messages: ChatMessage[]
  ): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
    return messages.map(msg => {
      if (msg.role === 'function') {
        return {
          role: 'function' as const,
          content: msg.content,
          name: msg.name || 'function',
        };
      }

      if (msg.role === 'tool') {
        return {
          role: 'tool' as const,
          content: msg.content,
          tool_call_id: msg.name || '',
        };
      }

      return {
        role: msg.role as 'system' | 'user' | 'assistant',
        content: msg.content,
      };
    });
  }
}
