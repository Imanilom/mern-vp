const API_BASE = import.meta.env.VITE_API_URL || '/api';
const TOKEN_KEY = 'vidyamedic_web_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('access_token');
}

export function saveToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('access_token');
}

async function request(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    const error = new Error(
      payload?.message || `Permintaan gagal (HTTP ${response.status}).`,
    );
    error.status = response.status;
    throw error;
  }
  return payload;
}

export const api = {
  async signin(email, password) {
    const result = await request('/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (result.token) saveToken(result.token);
    return result;
  },
  async me() {
    const result = await request('/auth/me');
    return result.user || result;
  },
  async listDoctorPatients() {
    const result = await request('/doctor/logs/patients');
    return result.data || [];
  },
  async listDoctorLogs({ patientId, category, cursor, limit = 30 } = {}) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (patientId) params.set('patient_id', patientId);
    if (category) params.set('category', category);
    if (cursor) params.set('cursor', cursor);
    return request(`/doctor/logs?${params.toString()}`);
  },
  async listDoctorCaparWindowNodes(patientId, date, allDates = false) {
    const params = new URLSearchParams({ patient_id: patientId });
    if (allDates) params.set('all_dates', 'true');
    else if (date) params.set('date', date);
    return request(`/doctor/capar-window-nodes?${params.toString()}`);
  },
  async listDoctorCaparRows(patientId, date, allDates = false) {
    const params = new URLSearchParams({ patient_id: patientId });
    if (allDates) params.set('all_dates', 'true');
    else if (date) params.set('date', date);
    const data = [];
    let result = await request(`/doctor/capar-visualization/rows?${params.toString()}`);
    data.push(...(result.data || []));
    while (result.truncated) {
      if (!Number.isSafeInteger(result.next_offset) || result.next_offset < 0) {
        throw new Error('Data baris belum lengkap: server tidak mengirim penanda halaman berikutnya.');
      }
      params.set('offset', String(result.next_offset));
      result = await request(`/doctor/capar-visualization/rows?${params.toString()}`);
      data.push(...(result.data || []));
    }
    data.sort((first, second) => (
      Number(first.timestamp_ms) - Number(second.timestamp_ms)
      || String(first._id).localeCompare(String(second._id))
    ));
    return { ...result, count: data.length, data, truncated: false };
  },
  async listDoctorCaparTemporalTimeline(
    patientId,
    date,
    allDates = false,
    deviceId = '',
    includeDetail = true,
  ) {
    const params = new URLSearchParams({ patient_id: patientId });
    if (allDates) params.set('all_dates', 'true');
    else if (date) params.set('date', date);
    if (deviceId) params.set('device_id', deviceId);
    if (!includeDetail) params.set('include_detail', 'false');
    return request(`/doctor/capar-visualization/timeline?${params.toString()}`);
  },
  async saveDoctorCaparDynamicProfile(profile) {
    return request('/doctor/capar-visualization/dynamic-profile', {
      method: 'POST',
      body: JSON.stringify(profile),
    });
  },
  async listDoctorCaparActivityEpisodes(patientId, date, allDates = false) {
    const params = new URLSearchParams({ patient_id: patientId });
    if (allDates) params.set('all_dates', 'true');
    else if (date) params.set('date', date);
    return request(`/doctor/capar-visualization/activities?${params.toString()}`);
  },
  async rebuildDoctorCaparActivityEpisodes(patientId, date, allDates = false) {
    return request('/doctor/capar-visualization/activities/rebuild', {
      method: 'POST',
      body: JSON.stringify({
        patient_id: patientId,
        ...(allDates ? { all_dates: true } : date ? { date } : {}),
      }),
    });
  },
  async saveDoctorCaparWindowNode(patientId, segmentId) {
    return request('/doctor/capar-window-nodes', {
      method: 'POST',
      body: JSON.stringify({ patient_id: patientId, segment_id: segmentId }),
    });
  },
  async saveDoctorCaparDailyAnalysis(patientId, date) {
    return request('/doctor/capar-window-analyses/daily', {
      method: 'POST',
      body: JSON.stringify({ patient_id: patientId, date }),
    });
  },
  async signout() {
    try {
      await request('/auth/signout');
    } finally {
      clearToken();
    }
  },
  async loadDashboard(periodDays = 30) {
    const safePeriodDays = [7, 30, 90].includes(periodDays) ? periodDays : 30;
    const periodStart = new Date(Date.now() - safePeriodDays * 24 * 60 * 60 * 1000);
    const periodEnd = new Date();
    const historyRanges = [];
    let rangeStart = periodStart;
    while (rangeStart < periodEnd) {
      const rangeEnd = new Date(Math.min(
        rangeStart.getTime() + 30 * 24 * 60 * 60 * 1000,
        periodEnd.getTime(),
      ));
      historyRanges.push({
        from: rangeStart.toISOString(),
        to: rangeEnd.toISOString(),
      });
      rangeStart = new Date(rangeEnd.getTime() + 1);
    }
    const from = periodStart.toISOString();
    const to = periodEnd.toISOString();
    const [overview, profile, insights, history, checkIns, patientActions] = await Promise.allSettled([
      request('/patient-app/overview'),
      request('/patient-app/profile'),
      request('/patient-app/capar-insights'),
      Promise.all(historyRanges.map((range) => request(
        `/patient-app/wearable/history?from=${encodeURIComponent(
          range.from,
        )}&to=${encodeURIComponent(range.to)}&bucket_minutes=30`,
      ))),
      request(
        `/patient-app/check-ins?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=100`,
      ),
      request('/patient-app/actions?limit=100'),
    ]);
    const historyData = history.status === 'fulfilled'
      ? history.value.flatMap((result) => result.data || [])
      : [];
    return {
      overview: overview.status === 'fulfilled' ? overview.value.data : null,
      profile: profile.status === 'fulfilled' ? profile.value.data : null,
      insights: insights.status === 'fulfilled' ? insights.value.data : null,
      history: historyData,
      checkIns: checkIns.status === 'fulfilled' ? checkIns.value.data || [] : [],
      patientActions: patientActions.status === 'fulfilled' ? patientActions.value.data || [] : [],
      periodDays: safePeriodDays,
      errors: [overview, profile, insights, history, checkIns, patientActions]
        .filter((item) => item.status === 'rejected')
        .map((item) => item.reason),
    };
  },
  async loadWearableHistory(fromDate, toDate) {
    const parseLocalDate = (value, endOfDay = false) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
      if (!match) throw new Error('Tanggal riwayat tidak valid.');
      const [, year, month, day] = match.slice(1).map(Number);
      const date = new Date(
        year,
        month - 1,
        day,
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0,
      );
      if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        throw new Error('Tanggal riwayat tidak valid.');
      }
      return date;
    };
    const rangeStart = parseLocalDate(fromDate);
    const rangeEnd = parseLocalDate(toDate, true);
    if (rangeStart > rangeEnd) {
      throw new Error('Tanggal awal harus sama dengan atau sebelum tanggal akhir.');
    }

    const ranges = [];
    let chunkStart = rangeStart;
    const maxChunkMilliseconds = 30 * 24 * 60 * 60 * 1000;
    while (chunkStart <= rangeEnd) {
      const chunkEnd = new Date(Math.min(
        chunkStart.getTime() + maxChunkMilliseconds - 1,
        rangeEnd.getTime(),
      ));
      ranges.push({ from: chunkStart.toISOString(), to: chunkEnd.toISOString() });
      chunkStart = new Date(chunkEnd.getTime() + 1);
    }
    const results = await Promise.all(ranges.map(({ from, to }) => request(
      `/patient-app/wearable/history?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&bucket_minutes=30`,
    )));
    return results
      .flatMap((result) => result.data || [])
      .sort((first, second) => new Date(first.recorded_at) - new Date(second.recorded_at));
  },
  async updateProfile(data) {
    return request('/patient-app/profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  async createCheckIn(data) {
    return request('/patient-app/check-ins', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  async createPatientAction(data) {
    return request('/patient-app/actions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  async updatePatientActionStatus(actionId, status) {
    return request(`/patient-app/actions/${encodeURIComponent(actionId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },
  async listScenarioSessions() {
    return request('/patient-app/scenario-sessions');
  },
  async listScenarioEvents(sessionId) {
    return request(
      `/patient-app/scenario-sessions/${encodeURIComponent(sessionId)}/events`,
    );
  },
};
