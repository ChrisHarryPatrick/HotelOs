import axios, { AxiosError } from 'axios';
import { forThisHost } from './lan';
import { setOnline } from './connection';
import { clearSession, getAccessToken, getRefreshToken, setTokens } from './tokens';

const API_BASE = forThisHost(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000');

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(config => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// One refresh at a time: several requests can fail together, and each refresh token works only once
let refreshing: Promise<string> | null = null;
function refreshAccessToken(): Promise<string> {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = getRefreshToken();
      if (!refreshToken) throw new Error('No refresh token');
      const { data } = await axios.post(`${API_BASE}/api/auth/refresh`, { refreshToken });
      if (getRefreshToken() !== refreshToken) throw new Error('No refresh token');
      setTokens(data, false);
      return data.accessToken as string;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

function signOutLocally() {
  clearSession();
  window.location.href = '/login';
}

api.interceptors.response.use(
  r => { setOnline(true); return r; },
  async (error: AxiosError<any>) => {
    if (!axios.isCancel(error)) setOnline(!!error.response);
    const original = error.config as any;
    const status = error.response?.status;
    if (status === 401 && original && !original._retry && !String(original.url).includes('/auth/login')) {
      original._retry = true;
      try {
        const token = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      } catch (e: any) {
        // Only the server can say the sign-in is over; a lost connection must not throw the person out
        if (e?.response?.status === 400 || e?.response?.status === 401 || e?.response?.status === 403 || e?.message === 'No refresh token') signOutLocally();
        else return Promise.reject(e);
      }
    }
    // A brand-new login must pick its own password first
    if (status === 403 && error.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED' && typeof window !== 'undefined' && window.location.pathname !== '/change-password') {
      window.location.href = '/change-password';
    }
    return Promise.reject(error);
  },
);

export function errorMessage(err: any, fallback = 'Something went wrong. Please try again.'): string {
  const status = err?.response?.status;
  if (!err?.response) return 'Cannot reach the server. Check your connection and try again.';
  if (status === 429) return err.response.data?.message || 'Too many attempts. Please wait a minute and try again.';
  const m = err.response.data?.message;
  if (Array.isArray(m)) return m[0];
  return typeof m === 'string' && m ? m : fallback;
}

export const authApi = {
  login: (email: string, password: string) => api.post('/auth/login', { email, password }),
  register: (data: any) => api.post('/auth/register', data),
  logout: () => {
    const refreshToken = getRefreshToken();
    if (refreshToken) api.post('/auth/logout', { refreshToken }).catch(() => {});
  },
  me: () => api.get('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) => api.post('/auth/change-password', { currentPassword, newPassword }),
};
