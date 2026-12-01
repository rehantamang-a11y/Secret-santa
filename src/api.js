export async function api(path, { body, headers = {} } = {}) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error ?? 'Something went wrong. Please try again.');
    error.status = response.status;
    throw error;
  }
  return result;
}

export const exchangePath = (id) => `/api/exchanges/${id}`;
export const joinPath = (id) => `/join/${id}`;
