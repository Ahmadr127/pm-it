'use strict';
/**
 * Klien API assets_rs.
 *
 * Semua akses master aset, lokasi, PIC, dan serah terima melewati layanan ini.
 * Tidak ada sinkronisasi tabel aset di pm-it; data PC/PM disimpan terpisah di
 * `pm_asset.assets` dan digabungkan di lapisan route/view.
 */
const config = require('../config');
const { webUrl } = config.assetsApi;

class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = 'ApiError';
    this.status = status || 502;
    this.payload = payload || null;
    // Teruskan error validasi per field dari Laravel agar form bisa menandai input.
    if (payload && payload.errors && typeof payload.errors === 'object') {
      this.errors = Object.fromEntries(
        Object.entries(payload.errors).map(([key, val]) => [key, Array.isArray(val) ? String(val[0]) : String(val)])
      );
    }
  }
}

function requireToken() {
  if (!config.assetsApi.token) {
    throw new ApiError('Token API assets_rs belum diisi (ASSETS_API_TOKEN).', 503);
  }
}

async function request(method, path, { query, body, form } = {}) {
  requireToken();
  const url = new URL(config.assetsApi.url + path);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      url.searchParams.set(k, String(v));
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.assetsApi.timeout);
  try {
    const headers = { Accept: 'application/json', Authorization: `Bearer ${config.assetsApi.token}` };
    let payload;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(url, { method, headers, body: payload, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* respons bukan JSON */ }

    if (!res.ok) {
      const message = json?.message || `API assets_rs menolak permintaan (HTTP ${res.status}).`;
      // Status 4xx diteruskan apa adanya (404/422 penting untuk pesan validasi);
      // gangguan di sisi API dipetakan ke 502 agar halaman menampilkan error server.
      const status = res.status >= 400 && res.status < 500 ? res.status : 502;
      throw new ApiError(message, status, json);
    }
    if (json && json.success === false) {
      throw new ApiError(json.message || 'Permintaan ke assets_rs gagal.', 502, json);
    }
    return json;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') throw new ApiError('API assets_rs tidak merespons (timeout).', 504);
    throw new ApiError(`Tidak dapat menghubungi API assets_rs: ${err.message}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ambil lampiran serah terima (biner) dengan Bearer token yang sama.
 * Mengembalikan objek Response agar route bisa meneruskan isinya ke browser.
 */
async function fetchAttachment(handoverId) {
  requireToken();
  const url = new URL(`${config.assetsApi.url}/handovers/${encodeURIComponent(handoverId)}/attachment`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.assetsApi.timeout);
  try {
    const res = await fetch(url, {
      headers: { Accept: '*/*', Authorization: `Bearer ${config.assetsApi.token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (_) { /* bukan JSON */ }
      const status = res.status >= 400 && res.status < 500 ? res.status : 502;
      throw new ApiError(json?.message || `Lampiran tidak dapat diambil (HTTP ${res.status}).`, status, json);
    }
    return res;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') throw new ApiError('API assets_rs tidak merespons (timeout).', 504);
    throw new ApiError(`Tidak dapat menghubungi API assets_rs: ${err.message}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

const assetsApi = {
  ApiError,
  isConfigured: () => Boolean(config.assetsApi.token),

  listAssets: (params = {}) => request('GET', '/assets', { query: params }),
  getAsset: (id) => request('GET', `/assets/${encodeURIComponent(id)}`),
  createAsset: (data) => request('POST', '/assets', { body: data }),
  updateAsset: (id, data) => request('PUT', `/assets/${encodeURIComponent(id)}`, { body: data }),
  deleteAsset: (id) => request('DELETE', `/assets/${encodeURIComponent(id)}`),
  options: () => request('GET', '/master/options'),
  handoverOptions: () => request('GET', '/handover-options'),

  listHandovers: (assetId, params = {}) => request('GET', `/assets/${encodeURIComponent(assetId)}/handovers`, { query: params }),
  listAllHandovers: (params = {}) => request('GET', '/handovers', { query: params }),
  createHandover: (assetId, data) => (typeof FormData !== 'undefined' && data instanceof FormData)
    ? request('POST', `/assets/${encodeURIComponent(assetId)}/handovers`, { form: data })
    : request('POST', `/assets/${encodeURIComponent(assetId)}/handovers`, { body: data }),
  fetchAttachment,

  listUsers: (params = {}) => request('GET', '/users', { query: params }),
  listUnits: () => request('GET', '/units'),
  syncUsers: () => request('POST', '/sync/users', { body: {} }),

  assetWebUrl: (id) => `${webUrl}/fixed-assets/${encodeURIComponent(id)}`,
  mappingPicWebUrl: () => `${webUrl}/pic-aliases`,
  handoverWebUrl: (assetId) => `${webUrl}/fixed-assets/${encodeURIComponent(assetId)}/handovers/create`,
};

module.exports = assetsApi;
