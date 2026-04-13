import axios from "axios";

// Do not set a global Content-Type. A default of application/json breaks
// multipart/form-data uploads (server sees JSON, file field missing → 422).
// Axios sets application/json automatically for plain object bodies.
const api = axios.create({
  baseURL: "/api",
});

export function setAuthToken(token) {
  if (token) {
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete api.defaults.headers.common.Authorization;
  }
}

export async function register(payload) {
  const { data } = await api.post("/auth/register", payload);
  return data;
}

export async function login(payload) {
  const { data } = await api.post("/auth/login", payload);
  return data;
}

export async function fetchDashboard() {
  const { data } = await api.get("/analytics/dashboard");
  return data;
}

export async function fetchAnalyticsInsights() {
  const { data } = await api.get("/analytics/insights");
  return data;
}

export async function fetchVideos() {
  const { data } = await api.get("/videos");
  return data;
}

/** Authenticated binary fetch for <video src={blobUrl}> (axios injects Bearer). */
export async function fetchVideoMediaBlob(videoId) {
  const { data } = await api.get(`/videos/${videoId}/media`, {
    responseType: "blob",
  });
  return data;
}

export async function uploadVideo(file) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post("/videos/upload", form);
  return data;
}

export async function fetchStreams() {
  const { data } = await api.get("/streams");
  return data;
}

export async function createStream(payload) {
  const { data } = await api.post("/streams", payload);
  return data;
}

export async function toggleStream(id) {
  const { data } = await api.patch(`/streams/${id}/toggle`);
  return data;
}

export async function fetchThreatPolicy() {
  const { data } = await api.get("/threat-policy");
  return data;
}

export async function updateThreatPolicy(body) {
  const { data } = await api.put("/threat-policy", body);
  return data;
}

/** One JPEG frame from getUserMedia → Groq analysis */
export async function analyzeBrowserFrame(body) {
  const { data } = await api.post("/streams/browser-analyze", body);
  return data;
}

export async function fetchModerationQueue() {
  const { data } = await api.get("/moderation/queue");
  return data;
}

export async function submitModerationDecision(id, body) {
  const { data } = await api.post(`/moderation/${id}/decision`, body);
  return data;
}

export default api;
