import { Capacitor } from "@capacitor/core";

const nativeApiOrigin = "https://fedora-1.tail0b4b1a.ts.net:8444";
const configuredOrigin = String(import.meta.env.VITE_API_BASE_URL || "").trim();

export const API_BASE_URL = (configuredOrigin || (Capacitor.isNativePlatform() ? nativeApiOrigin : "")).replace(/\/+$/, "");

export function apiUrl(path) {
  const value = String(path || "/");
  if (/^https?:\/\//i.test(value)) return value;
  return API_BASE_URL + (value.startsWith("/") ? value : "/" + value);
}

export function resolveApiPayload(value, key = "") {
  if (typeof value === "string") {
    return /url/i.test(key) && value.startsWith("/api/") ? apiUrl(value) : value;
  }
  if (Array.isArray(value)) return value.map(item => resolveApiPayload(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, resolveApiPayload(item, field)]));
  }
  return value;
}
