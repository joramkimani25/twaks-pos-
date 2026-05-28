import { apiPost } from './client';

export interface StkPushResponse {
  mock?: boolean;
  configured?: boolean;
  phone?: string;
  amount?: number;
  reference?: string | null;
  checkout_request_id?: string | null;
  passkey_configured?: boolean;
  message?: string;
}

export function initiateStkPush(phone: string, amount: number): Promise<StkPushResponse> {
  return apiPost<StkPushResponse>('/payments/stk-push', { phone, amount });
}
