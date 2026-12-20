export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function describe(detail, status) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((e) => {
        const field = (e.loc || []).filter((x) => x !== "body" && typeof x === "string").pop();
        const msg = String(e.msg || "Invalid value").replace(/^Value error, /, "");
        if (!field) return msg;
        const name = field.replace(/_/g, " ");
        return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${msg}`;
      })
      .join(". ");
  }
  return `Something went wrong (${status}).`;
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/api/auth/login")) window.dispatchEvent(new Event("bh:unauth"));
    throw new ApiError(describe(data && data.detail, res.status), res.status);
  }
  return data;
}

export const get = (p) => api("GET", p);
export const post = (p, b = {}) => api("POST", p, b);
export const patch = (p, b = {}) => api("PATCH", p, b);
export const del = (p) => api("DELETE", p);
export const qs = (obj) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== "" && v != null && v !== false) u.set(k, v === true ? "true" : v);
  return u.toString();
};
