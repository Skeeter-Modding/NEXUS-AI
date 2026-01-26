import Anthropic from '@anthropic-ai/sdk';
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
 * Anthropic Provider Implementation
 */
export class AnthropicProvider extends BaseAIProvider {
  private client: Anthropic;

  constructor(config: ProviderConfig) {
    super('anthropic', config);

    this.client = new Anthropic({
      apiKey: config.apiKey,
      timeout: config.timeout,
      maxRetries: 0, // We handle retries ourselves
    });

    this.initializeModels();
  }

  private initializeModels(): void {
    const models: ModelInfo[] = [
      {
        id: 'claude-3-opus-20240229',
        name: 'Claude 3 Opus',
        provider: 'anthropic',
        type: 'chat',
        contextWindow: 200000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.015, completionPer1k: 0.075 },
        capabilities: { vision: true, streaming: true },
      },
      {
        id: 'claude-3-sonnet-20240229',
        name: 'Claude 3 Sonnet',
        provider: 'anthropic',
        type: 'chat',
        contextWindow: 200000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.003, completionPer1k: 0.015 },
        capabilities: { vision: true, streaming: true },
      },
      {
        id: 'claude-3-haiku-20240307',
        name: 'Claude 3 Haiku',
        provider: 'anthropic',
        type: 'chat',
        contextWindow: 200000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.00025, completionPer1k: 0.00125 },
        capabilities: { vision: true, streaming: true },
      },
      {
        id: 'claude-3-5-sonnet-20240620',
        name: 'Claude 3.5 Sonnet',
        provider: 'anthropic',
        type: 'chat',
        contextWindow: 200000,
        maxOutputTokens: 8192,
        pricing: { promptPer1k: 0.003, completionPer1k: 0.015 },
        capabilities: { vision: true, streaming: true },
      },
      {
        id: 'claude-2.1',
        name: 'Claude 2.1',
        provider: 'anthropic',
        type: 'chat',
        contextWindow: 200000,
        maxOutputTokens: 4096,
        pricing: { promptPer1k: 0.008, completionPer1k: 0.024 },
        capabilities: { streaming: true },
      },
    ];

    for (const model of models) {
      this.models.set(model.id, model);
    }
  }

  async createCompletion(options: CompletionOptions): Promise<ChatCompletionResponse> {
    const startTime = Date.now();

    const { systemMessage, messages } = this.formatMessages(options.messages);

    const response = await this.withRetry(async () => {
      return this.client.messages.create({
        model: options.model,
        max_tokens: options.maxTokens || 4096,
        system: systemMessage,
        messages,
        temperature: options.temperature,
        top_p: options.topP,
        stop_sequences: options.stop,
      });
    });

    const latencyMs = Date.now() - startTime;

    // Extract text content
    let content = '';
    for (const block of response.content) {
      if (block.type === 'text') {
        content += block.text;
      }
    }

    const usage: TokenUsage = {
      promptTokens: response.usage.input_tokens,
      completionTokens: response.usage.output_tokens,
      totalTokens: response.usage.input_tokens + response.usage.output_tokens,
    };

    return {
      id: response.id,
      model: response.model,
      provider: 'anthropic',
      message: {
        role: 'assistant',
        content,
      },
      usage,
      finishReason: response.stop_reason || 'stop',
      latencyMs,
    };
  }

  async *createCompletionStream(
    options: CompletionOptions
  ): AsyncGenerator<StreamChunk, void, unknown> {
    const { systemMessage, messages } = this.formatMessages(options.messages);

    const stream = await this.client.messages.stream({
      model: options.model,
      max_tokens: options.maxTokens || 4096,
      system: systemMessage,
      messages,
      temperature: options.temperature,
      top_p: options.topP,
      stop_sequences: options.stop,
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta') {
        const delta = event.delta;
        if ('text' in delta) {
          yield {
            id: `stream_${Date.now()}`,
            delta: {
              content: delta.text,
            },
          };
        }
      }

      if (event.type === 'message_stop') {
        yield {
          id: `stream_${Date.now()}`,
          delta: {},
          finishReason: 'stop',
        };
      }
    }
  }

  async createEmbeddings(
    _input: string | string[],
    _model?: string
  ): Promise<EmbeddingResponse> {
    // Anthropic doesn't have a native embedding API
    // In production, you'd use a different provider or Voyage AI
    throw new Error('Anthropic does not provide embedding models. Use OpenAI or another provider.');
  }

  estimateTokens(text: string): number {
    // Anthropic uses similar tokenization to OpenAI
    // Rough estimation: ~4 characters per token for English
    return Math.ceil(text.length / 4);
  }

  private formatMessages(messages: ChatMessage[]): {
    systemMessage: string;
    messages: Anthropic.MessageParam[];
  } {
    let systemMessage = '';
    const formattedMessages: Anthropic.MessageParam[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemMessage += msg.content + '\n';
      } else if (msg.role === 'user' || msg.role === 'assistant') {
        formattedMessages.push({
          role: msg.role,
          content: msg.content,
        });
      } else if (msg.role === 'function' || msg.role === 'tool') {
        // Convert function/tool responses to user messages with context
        formattedMessages.push({
          role: 'user',
          content: `[Function Result: ${msg.name}]\n${msg.content}`,
        });
      }
    }

    // Ensure alternating user/assistant messages
    const cleanedMessages = this.ensureAlternatingMessages(formattedMessages);

    return {
      systemMessage: systemMessage.trim(),
      messages: cleanedMessages,
    };
  }

  private ensureAlternatingMessages(
    messages: Anthropic.MessageParam[]
  ): Anthropic.MessageParam[] {
    if (messages.length === 0) return messages;

    const result: Anthropic.MessageParam[] = [];
    let lastRole: string | null = null;

    for (const msg of messages) {
      if (lastRole === msg.role) {
        // Merge with previous message of same role
        const last = result[result.length - 1];
        if (typeof last.content === 'string' && typeof msg.content === 'string') {
          last.content = `${last.content}\n\n${msg.content}`;
        }
      } else {
        result.push({ ...msg });
        lastRole = msg.role;
      }
    }

    // Anthropic requires first message to be from user
    if (result.length > 0 && result[0].role !== 'user') {
      result.unshift({
        role: 'user',
        content: 'Continue the conversation.',
      });
    }

    return result;
  }
}
