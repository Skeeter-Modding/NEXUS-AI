import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/auth';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Separate instance for refresh requests (no interceptors to avoid loops)
const refreshApi = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Track if we're currently refreshing to prevent multiple refresh calls
let isRefreshing = false;
let refreshPromise: Promise<boolean> | null = null;

// Request interceptor - add auth token
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const { accessToken } = useAuthStore.getState();

  if (accessToken && config.headers) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  return config;
});

// Response interceptor - handle token refresh
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // Skip refresh logic for auth endpoints to prevent loops
    if (originalRequest.url?.includes('/auth/refresh') ||
        originalRequest.url?.includes('/auth/login') ||
        originalRequest.url?.includes('/auth/register')) {
      return Promise.reject(error);
    }

    // If 401 and not already retried, try to refresh token
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      // If already refreshing, wait for that to complete
      if (isRefreshing && refreshPromise) {
        const success = await refreshPromise;
        if (success) {
          const { accessToken } = useAuthStore.getState();
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          }
          return api(originalRequest);
        }
        return Promise.reject(error);
      }

      // Start refresh
      isRefreshing = true;
      refreshPromise = (async () => {
        try {
          const { refreshToken, logout } = useAuthStore.getState();
          if (!refreshToken) {
            logout();
            return false;
          }

          const response = await refreshApi.post('/auth/refresh', { refreshToken });
          const { tokens } = response.data.data;

          useAuthStore.setState({
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
          });

          return true;
        } catch {
          useAuthStore.getState().logout();
          return false;
        } finally {
          isRefreshing = false;
          refreshPromise = null;
        }
      })();

      const success = await refreshPromise;

      if (success) {
        const { accessToken } = useAuthStore.getState();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        }
        return api(originalRequest);
      }
    }

    return Promise.reject(error);
  }
);

// API helper functions
export const authApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),

  register: (data: {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
    organizationName: string;
  }) => api.post('/auth/register', data),

  logout: () => api.post('/auth/logout'),

  me: () => api.get('/auth/me'),
};

export const projectsApi = {
  list: (params?: { page?: number; limit?: number }) =>
    api.get('/projects', { params }),

  create: (data: { name: string; description?: string }) =>
    api.post('/projects', data),

  get: (id: string) => api.get(`/projects/${id}`),

  update: (id: string, data: Partial<{ name: string; description: string }>) =>
    api.patch(`/projects/${id}`, data),

  delete: (id: string) => api.delete(`/projects/${id}`),
};

export const aiApi = {
  chat: (data: {
    messages: Array<{ role: string; content: string }>;
    model?: string;
    temperature?: number;
    maxTokens?: number;
  }) => api.post('/ai/chat', data),

  models: () => api.get('/ai/models'),

  estimate: (data: {
    messages: Array<{ role: string; content: string }>;
    model?: string;
  }) => api.post('/ai/estimate', data),
};

export const apiKeysApi = {
  list: () => api.get('/api-keys'),

  create: (data: { name: string; permissions?: string[] }) =>
    api.post('/api-keys', data),

  revoke: (id: string) => api.post(`/api-keys/${id}/revoke`),

  delete: (id: string) => api.delete(`/api-keys/${id}`),
};

export const billingApi = {
  plans: () => api.get('/billing/plans'),

  subscription: () => api.get('/billing/subscription'),

  checkout: (planId: string) => api.post('/billing/checkout', { planId }),

  portal: () => api.post('/billing/portal'),

  usage: (period?: string) => api.get('/billing/usage', { params: { period } }),

  invoices: () => api.get('/billing/invoices'),
};

export const organizationApi = {
  current: () => api.get('/organizations/current'),

  update: (data: { name?: string; logo?: string }) =>
    api.patch('/organizations/current', data),

  users: () => api.get('/organizations/current/users'),

  inviteUser: (data: { email: string; role?: string }) =>
    api.post('/organizations/current/users/invite', data),

  usage: () => api.get('/organizations/current/usage'),
};

export const wikiApi = {
  // Pages
  listPages: (params?: {
    page?: number;
    limit?: number;
    status?: string;
    visibility?: string;
    categoryId?: string;
    tags?: string;
    search?: string;
    parentId?: string;
  }) => api.get('/wiki/pages', { params }),

  getPageTree: (status?: string) =>
    api.get('/wiki/pages/tree', { params: { status } }),

  searchPages: (q: string, limit?: number) =>
    api.get('/wiki/pages/search', { params: { q, limit } }),

  getPageBySlug: (slug: string) =>
    api.get(`/wiki/pages/by-slug/${slug}`),

  getPage: (id: string) =>
    api.get(`/wiki/pages/${id}`),

  createPage: (data: {
    title: string;
    content: string;
    slug?: string;
    excerpt?: string;
    parentId?: string;
    categoryId?: string;
    tags?: string[];
    icon?: string;
    coverImage?: string;
    status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
    visibility?: 'PUBLIC' | 'INTERNAL' | 'PRIVATE';
  }) => api.post('/wiki/pages', data),

  updatePage: (id: string, data: {
    title?: string;
    content?: string;
    slug?: string;
    excerpt?: string;
    parentId?: string | null;
    categoryId?: string | null;
    tags?: string[];
    icon?: string | null;
    coverImage?: string | null;
    status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
    visibility?: 'PUBLIC' | 'INTERNAL' | 'PRIVATE';
    changeNote?: string;
  }) => api.patch(`/wiki/pages/${id}`, data),

  deletePage: (id: string) =>
    api.delete(`/wiki/pages/${id}`),

  getRevisions: (pageId: string, params?: { page?: number; limit?: number }) =>
    api.get(`/wiki/pages/${pageId}/revisions`, { params }),

  restoreRevision: (pageId: string, revisionId: string) =>
    api.post(`/wiki/pages/${pageId}/revisions/${revisionId}/restore`),

  // Categories
  listCategories: () =>
    api.get('/wiki/categories'),

  createCategory: (data: {
    name: string;
    slug?: string;
    description?: string;
    icon?: string;
    color?: string;
  }) => api.post('/wiki/categories', data),

  updateCategory: (id: string, data: {
    name?: string;
    slug?: string;
    description?: string;
    icon?: string;
    color?: string;
    sortOrder?: number;
  }) => api.patch(`/wiki/categories/${id}`, data),

  deleteCategory: (id: string) =>
    api.delete(`/wiki/categories/${id}`),
};
