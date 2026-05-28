import type { PaginatedResponse } from '../types';

const BASE_URL = '/api';

function getToken(): string | null {
  return localStorage.getItem('pos_token');
}

function getBranchId(): string | null {
  return localStorage.getItem('pos_branch_id');
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public errors?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Params = Record<string, string | number | boolean | undefined>;

function buildUrl(path: string, params?: Params): string {
  if (!params) return path;
  const filtered = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  if (!filtered.length) return path;
  return path + '?' + new URLSearchParams(filtered.map(([k, v]) => [k, String(v)])).toString();
}

function makeHeaders(extra?: Record<string, string>): Record<string, string> {
  const token    = getToken();
  const branchId = getBranchId();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  if (token)    headers['Authorization'] = `Bearer ${token}`;
  if (branchId) headers['X-Branch-ID']   = branchId;
  return headers;
}

async function rawFetch(
  path: string,
  options: RequestInit = {}
): Promise<{ success: boolean; message: string; data?: unknown; meta?: unknown; errors?: unknown }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: makeHeaders(options.headers as Record<string, string>),
    credentials: 'include',
  });

  let json: { success: boolean; message: string; data?: unknown; meta?: unknown; errors?: unknown };
  try {
    json = await res.json();
  } catch {
    throw new ApiError(`HTTP ${res.status}`, res.status);
  }

  if (!res.ok || !json.success) {
    if (res.status === 401) {
      localStorage.removeItem('pos_token');
      localStorage.removeItem('pos_branch_id');
      window.location.href = '/login';
    }
    throw new ApiError(json.message || 'Request failed', res.status, json.errors);
  }

  return json;
}

// ── Regular (non-paginated) requests — returns json.data ─────────────────────

export async function apiFetch<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const json = await rawFetch(path, options);
  return json.data as T;
}

export async function apiGet<T = unknown>(path: string, params?: Params): Promise<T> {
  return apiFetch<T>(buildUrl(path, params), { method: 'GET' });
}

export async function apiPost<T = unknown>(path: string, data?: unknown): Promise<T> {
  return apiFetch<T>(path, { method: 'POST', body: JSON.stringify(data) });
}

export async function apiPut<T = unknown>(path: string, data?: unknown): Promise<T> {
  return apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(data) });
}

export async function apiDelete<T = unknown>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: 'DELETE' });
}

// ── Paginated requests — returns { data[], meta } ─────────────────────────────

export async function apiGetPaginated<T>(
  path: string,
  params?: Params
): Promise<PaginatedResponse<T>> {
  const json = await rawFetch(buildUrl(path, params), { method: 'GET' });
  return {
    success: true,
    data:    (json.data  as T[])                           ?? [],
    meta:    (json.meta  as PaginatedResponse<T>['meta'])  ?? { total: 0, page: 1, per_page: 20, pages: 0 },
  };
}
