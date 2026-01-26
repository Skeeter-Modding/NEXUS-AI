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
