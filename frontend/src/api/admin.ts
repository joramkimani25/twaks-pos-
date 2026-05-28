import { apiGet, apiGetPaginated, apiPost, apiPut, apiDelete } from './client';
import type { User, Branch } from '../types';

export interface AdminUser extends User {
  active: boolean;
  created_at: string;
  branches: string[];
}

export interface AuditEvent {
  id: number;
  user_id?: string;
  username?: string;
  full_name?: string;
  branch_id?: string;
  action: string;
  resource_type?: string;
  resource_id?: string;
  details?: unknown;
  ip_address?: string;
  created_at: string;
}

export const adminApi = {
  users() {
    return apiGet<AdminUser[]>('/admin/users');
  },

  createUser(data: {
    username: string;
    password: string;
    full_name?: string;
    email?: string;
    role: string;
    branches: string[];
  }) {
    return apiPost('/admin/users', data);
  },

  updateUser(id: string, data: Partial<AdminUser> & { password?: string; branches?: string[] }) {
    return apiPut(`/admin/users/${id}`, data);
  },

  deleteUser(id: string) {
    return apiDelete(`/admin/users/${id}`);
  },

  audit(params?: { page?: number; per_page?: number; from?: string; to?: string; q?: string }) {
    return apiGetPaginated<AuditEvent>('/admin/audit', params as Record<string, string | number | boolean | undefined>);
  },

  roles() {
    return apiGet('/admin/roles');
  },

  branches() {
    return apiGet<Branch[]>('/branches');
  },
};
