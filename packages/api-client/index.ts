export const apiOrigin = (process.env.NEXT_PUBLIC_API_ORIGIN || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: string[] = []) { super(message); }
}
async function request(path: string, method: string, body?: unknown) {
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(apiOrigin + '/api/v1' + path, {
      method, credentials: 'include', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { ...(method === 'GET' ? {} : { 'x-mci-request': '1' }),
        ...(body !== undefined && !multipart ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : multipart ? body as FormData : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Não foi possível contactar o servidor. Verifique a ligação e tente novamente.');
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('mci-session-ended'));
    throw new ApiError(response.status, error?.message || 'Não foi possível concluir o pedido.', error?.fields || []);
  }
  return response;
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const result = await request(path, method, body);
  return result.json() as Promise<T>;
}
export async function download(body: unknown, filename: string) {
  const response = await request('/exports', 'POST', body);
  const objectUrl = URL.createObjectURL(await response.blob());
  const anchor = Object.assign(document.createElement('a'), { href: objectUrl, download: filename });
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
export type { paths, operations } from './schema';
