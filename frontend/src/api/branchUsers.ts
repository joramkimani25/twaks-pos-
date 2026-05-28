import { apiGet, apiPost, apiPut } from './client';

export interface BranchUser {
  id: string;
  username: string;
  full_name: string;
  email?: string;
  role: 'cashier' | 'super_cashier' | 'stock_controller' | 'manager';
  active: boolean;
  created_at: string;
}

export interface CreateBranchUserPayload {
  username: string;
  password: string;
  full_name?: string;
  email?: string;
  role?: 'cashier' | 'super_cashier' | 'stock_controller';
}

export interface UpdateBranchUserPayload {
  full_name?: string;
  email?: string;
  password?: string;
  active?: boolean;
  role?: 'cashier' | 'super_cashier' | 'stock_controller' | 'manager';
}

export const branchUsersApi = {
  list(): Promise<BranchUser[]> {
    return apiGet<BranchUser[]>('/branch-users');
  },

  create(data: CreateBranchUserPayload): Promise<{ id: string }> {
    return apiPost<{ id: string }>('/branch-users', data);
  },

  update(id: string, data: UpdateBranchUserPayload): Promise<null> {
    return apiPut<null>(`/branch-users/${id}`, data);
  },
};
