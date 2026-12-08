import { useEffect, useState } from "react";
import type { CameraInfo, Config, SystemState } from "./model";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : `${r.status} ${r.statusText}`);
  }
  return r.json();
}

export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** Live backend state over WebSocket, reconnecting every 1.5 s while the backend is down. */
export function useSystem() {
  const [sys, setSys] = useState<SystemState | null>(null);
  const [online, setOnline] = useState(false);
  useEffect(() => {
    let ws: WebSocket;
    let retry: number;
    let closed = false;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      ws.onopen = () => setOnline(true);
      ws.onmessage = (e) => setSys(JSON.parse(e.data));
      ws.onclose = () => {
        setOnline(false);
        if (!closed) retry = window.setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      ws.close();
    };
  }, []);
  return { sys, online };
}

/** Camera status, polled twice a second while the backend is reachable. */
export function useCamera(online: boolean) {
  const [camera, setCamera] = useState<CameraInfo | null>(null);
  useEffect(() => {
    if (!online) return;
    const poll = () => api<CameraInfo>("/api/camera").then(setCamera, () => setCamera(null));
    poll();
    const id = setInterval(poll, 500);
    return () => clearInterval(id);
  }, [online]);
  return camera;
}

export function useConfig(online: boolean) {
  const [config, setConfig] = useState<Config | null>(null);
  useEffect(() => {
    if (online) api<Config>("/api/config").then(setConfig, () => setConfig(null));
  }, [online]);
  return config;
}
