/** Client gọi API (cùng origin qua rewrite /api). Lỗi luôn có message tiếng Việt từ server. */
export class ApiError extends Error {
  constructor(message: string, public status: number, public issues?: { path: string; message: string }[]) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    ...rest,
    headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(body?.message ?? (res.status === 429 ? 'Bạn thao tác quá nhanh, vui lòng thử lại sau' : 'Đã có lỗi xảy ra'), res.status, body?.issues);
  }
  return body as T;
}

export const post = <T = unknown>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });
export const put = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: 'PUT', json });
export const patch = <T = unknown>(path: string, json: unknown) => api<T>(path, { method: 'PATCH', json });
export const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });

export async function uploadFile(file: File, purpose: 'AVATAR' | 'CREDENTIAL' | 'HOMEWORK' | 'CHAT') {
  const form = new FormData();
  form.append('file', file);
  return api<{ id: string; mimeType: string }>(`/files?purpose=${purpose}`, { method: 'POST', body: form });
}

/** Gọi API từ server component (SSR) — dùng URL nội bộ. */
export async function serverApi<T>(path: string, revalidate = 60): Promise<T | null> {
  const base = process.env.API_INTERNAL_URL || 'http://localhost:4000';
  try {
    const res = await fetch(`${base}/api${path}`, { next: { revalidate } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
