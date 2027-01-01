export const API = import.meta.env.VITE_API_URL || "http://localhost:8000/api";

export async function request(path, options) {
  const token = localStorage.getItem("token");
  const res = await fetch(API + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
  });
  if (res.status === 401 && token) { // expired session
    localStorage.removeItem("token");
    window.location.reload();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(Array.isArray(body.detail) ? body.detail.map((e) => `${e.loc.at(-1)}: ${e.msg}`).join(", ") : body.detail || "Request failed");
  }
  return res.status === 204 ? null : res.json();
}
