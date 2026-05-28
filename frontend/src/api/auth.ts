import { apiFetch, apiGet, apiPost } from './client';
import type { Branch, User } from '../types';

export interface LoginResponse {
  token: string;
  user: User;
  branches: Branch[];
}

export interface MeResponse {
  user: User;
  branches: Branch[];
}

export const authApi = {
  login(username: string, password: string) {
    return apiFetch<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  logout() {
    return apiPost('/auth/logout');
  },

  me() {
    return apiGet<MeResponse>('/auth/me');
  },

  selectBranch(branchId: string) {
    return apiPost<{ branch: Branch }>('/auth/select-branch', { branch_id: branchId });
  },
};
