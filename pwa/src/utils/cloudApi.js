export class CloudApiError extends Error {
  constructor(message, status, isNetworkError = false) {
    super(message);
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

async function apiFetch(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch {
    throw new CloudApiError('لا يوجد اتصال بالإنترنت — تعذر الوصول للسيرفر', 0, true);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg = data?.error || `تعذر إتمام الطلب (HTTP ${res.status})`;
    throw new CloudApiError(msg, res.status, false);
  }

  return data;
}

export function cloudGetAuthParams(username) {
  return apiFetch('/api/auth/params', {
    method: 'POST',
    body: JSON.stringify({ username }),
  });
}

export function cloudRegister(payload) {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function cloudLogin(username, clientVerifier) {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, clientVerifier }),
  });
}

export function cloudLogout() {
  return apiFetch('/api/auth/logout', { method: 'POST' });
}

export function cloudFetchVault() {
  return apiFetch('/api/vault', { method: 'GET' });
}

export function cloudSaveSlice(payload) {
  return apiFetch('/api/vault', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function cloudSaveFullVault(fullVault, meta = {}) {
  return apiFetch('/api/vault', {
    method: 'PUT',
    body: JSON.stringify({ fullVault, ...meta }),
  });
}

export function cloudChangePassword(payload) {
  return apiFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function cloudDeleteAccount(clientVerifier) {
  return apiFetch('/api/auth/delete-account', {
    method: 'POST',
    body: JSON.stringify({ clientVerifier }),
  });
}

export function cloudResetPassword(payload) {
  return apiFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
