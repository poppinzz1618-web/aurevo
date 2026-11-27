import { getToken } from 'firebase/app-check';
import { getFirebaseServices } from './app';

export interface RestaurantRegistrationRequest {
  id: string;
  applicantUid: string;
  email: string;
  restaurantName: string;
  ownerName: string;
  phone: string;
  address: string;
  description?: string;
  gstin?: string;
  legalBusinessName?: string;
  gstAddress?: string;
  logoUrl?: string;
  status: 'pending_review' | 'approved' | 'rejected';
  restaurantId?: string;
  restaurantSlug?: string;
  createdAt?: unknown;
}

interface WorkerResponse<T> {
  ok?: boolean;
  error?: { message?: string };
  [key: string]: unknown;
}

async function callRegistrationWorker<T>(path: string, body: Record<string, unknown> = {}): Promise<T> {
  const services = getFirebaseServices();
  if (!services) throw new Error('Firebase is not configured.');
  const user = services.auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  if (!services.appCheck) throw new Error('App Check is not initialized. Refresh and try again.');
  const [idToken, appCheckToken] = await Promise.all([
    user.getIdToken(true),
    getToken(services.appCheck, false),
  ]);
  const baseUrl = import.meta.env.VITE_AUREVO_ORDER_API_URL?.trim();
  if (!baseUrl) throw new Error('AUREVO backend API URL is not configured.');
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'X-Firebase-AppCheck': appCheckToken.token,
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as WorkerResponse<T>;
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error?.message || 'AUREVO backend request failed.');
  }
  return payload as T;
}

export async function submitRestaurantRegistration(details: {
  restaurantName: string;
  ownerName: string;
  phone: string;
  address: string;
  description?: string;
  gstin?: string;
  legalBusinessName?: string;
  gstAddress?: string;
  logoUrl?: string;
}): Promise<{ requestId: string; status: 'pending_review' }> {
  return callRegistrationWorker('/registration/submit', details);
}

export async function listRegistrationRequests(): Promise<RestaurantRegistrationRequest[]> {
  const result = await callRegistrationWorker<{ requests: RestaurantRegistrationRequest[] }>('/registration/list');
  return result.requests;
}

export async function decideRegistration(
  requestId: string,
  decision: 'approve' | 'reject',
  reason = ''
): Promise<void> {
  await callRegistrationWorker('/registration/decision', { requestId, decision, reason });
}
