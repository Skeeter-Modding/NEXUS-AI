import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '../store/auth';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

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

    // If 401 and not already retried, try to refresh token
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      const { refreshAuth, logout } = useAuthStore.getState();
      const success = await refreshAuth();

      if (success) {
        // Retry the original request with new token
        const { accessToken } = useAuthStore.getState();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        }
        return api(originalRequest);
      }

      // Refresh failed, logout
      logout();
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
