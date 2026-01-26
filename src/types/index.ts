/**
 * Core type definitions for the Nexus AI Platform
 */

// ============================================
// API Types
// ============================================

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
  meta?: ResponseMeta;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  stack?: string;
}

export interface ResponseMeta {
  requestId: string;
  timestamp: string;
  pagination?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface PaginatedRequest {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

// ============================================
// Authentication Types
// ============================================

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  role: string;
  organizationId: string;
  permissions: string[];
}

export interface LoginRequest {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  organizationName: string;
}

export interface TokenRefreshRequest {
  refreshToken: string;
}

// ============================================
// AI Types
// ============================================

export type AIProvider = 'openai' | 'anthropic' | 'cohere' | 'huggingface' | 'custom';

export interface AIModelConfig {
  provider: AIProvider;
  model: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  stop?: string[];
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'function' | 'tool';
  content: string;
  name?: string;
  functionCall?: {
    name: string;
    arguments: string;
  };
  toolCalls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatCompletionRequest {
  messages: ChatMessage[];
  model?: string;
  provider?: AIProvider;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  functions?: FunctionDefinition[];
  tools?: ToolDefinition[];
}

export interface ChatCompletionResponse {
  id: string;
  model: string;
  provider: AIProvider;
  message: ChatMessage;
  usage: TokenUsage;
  finishReason: string;
  latencyMs: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface FunctionDefinition {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

export interface ToolDefinition {
  type: 'function';
  function: FunctionDefinition;
}

// ============================================
// Embedding Types
// ============================================

export interface EmbeddingRequest {
  input: string | string[];
  model?: string;
  provider?: AIProvider;
}

export interface EmbeddingResponse {
  embeddings: number[][];
  model: string;
  usage: {
    totalTokens: number;
  };
}

// ============================================
// Organization Types
// ============================================

export interface OrganizationSettings {
  defaultModel?: string;
  defaultProvider?: AIProvider;
  enabledProviders?: AIProvider[];
  customBranding?: {
    primaryColor?: string;
    logo?: string;
    favicon?: string;
  };
  securitySettings?: {
    ipWhitelist?: string[];
    requireMfa?: boolean;
    sessionTimeout?: number;
  };
}

export interface OrganizationFeatures {
  maxProjects: number;
  maxConversationsPerDay: number;
  maxTokensPerMonth: number;
  customModels: boolean;
  advancedAnalytics: boolean;
  prioritySupport: boolean;
  ssoEnabled: boolean;
  apiAccess: boolean;
  webhooks: boolean;
}

// ============================================
// Webhook Types
// ============================================

export type WebhookEvent =
  | 'conversation.created'
  | 'conversation.completed'
  | 'message.created'
  | 'user.created'
  | 'user.deleted'
  | 'api_key.created'
  | 'api_key.revoked'
  | 'usage.limit_reached'
  | 'billing.payment_succeeded'
  | 'billing.payment_failed';

export interface WebhookPayload {
  id: string;
  event: WebhookEvent;
  timestamp: string;
  data: Record<string, unknown>;
  organizationId: string;
}

// ============================================
// Plugin Types
// ============================================

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  homepage?: string;
  icon?: string;
  permissions: PluginPermission[];
  hooks: PluginHook[];
  settings?: PluginSetting[];
}

export type PluginPermission =
  | 'read:conversations'
  | 'write:conversations'
  | 'read:users'
  | 'write:users'
  | 'read:projects'
  | 'write:projects'
  | 'execute:ai'
  | 'manage:webhooks';

export interface PluginHook {
  name: string;
  event: string;
  handler: string;
}

export interface PluginSetting {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'select';
  label: string;
  description?: string;
  default?: unknown;
  options?: { label: string; value: unknown }[];
  required?: boolean;
}

// ============================================
// Analytics Types
// ============================================

export interface UsageAnalytics {
  period: {
    start: string;
    end: string;
  };
  summary: {
    totalApiCalls: number;
    totalTokensUsed: number;
    totalCost: number;
    averageLatency: number;
  };
  byModel: {
    model: string;
    provider: AIProvider;
    calls: number;
    tokens: number;
    cost: number;
  }[];
  byDay: {
    date: string;
    calls: number;
    tokens: number;
  }[];
}

export interface ConversationAnalytics {
  totalConversations: number;
  averageMessagesPerConversation: number;
  averageConversationLength: number;
  topTopics: {
    topic: string;
    count: number;
  }[];
  satisfactionScore?: number;
}

// ============================================
// Error Codes
// ============================================

export enum ErrorCode {
  // Authentication
  INVALID_CREDENTIALS = 'AUTH001',
  TOKEN_EXPIRED = 'AUTH002',
  TOKEN_INVALID = 'AUTH003',
  UNAUTHORIZED = 'AUTH004',
  FORBIDDEN = 'AUTH005',
  MFA_REQUIRED = 'AUTH006',
  ACCOUNT_LOCKED = 'AUTH007',

  // Validation
  VALIDATION_ERROR = 'VAL001',
  INVALID_INPUT = 'VAL002',
  MISSING_FIELD = 'VAL003',

  // Rate Limiting
  RATE_LIMITED = 'RATE001',
  QUOTA_EXCEEDED = 'RATE002',

  // AI
  AI_ERROR = 'AI001',
  AI_TIMEOUT = 'AI002',
  AI_RATE_LIMITED = 'AI003',
  MODEL_NOT_AVAILABLE = 'AI004',
  CONTENT_BLOCKED = 'AI005',

  // Resources
  NOT_FOUND = 'RES001',
  ALREADY_EXISTS = 'RES002',
  CONFLICT = 'RES003',

  // Billing
  PAYMENT_REQUIRED = 'BILL001',
  SUBSCRIPTION_INACTIVE = 'BILL002',

  // System
  INTERNAL_ERROR = 'SYS001',
  SERVICE_UNAVAILABLE = 'SYS002',
  DATABASE_ERROR = 'SYS003',
}
