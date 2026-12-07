/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Tagoloan Water District - Real-Time WebSocket Synchronization Layer
 * Features exponential backoff, continuous reconnection, heartbeat watchdog,
 * offline recovery, message queuing, and rich telemetry logging.
 */

export type SocketState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WebSocketMessage {
  type: string;
  payload?: any;
  timestamp?: number | string;
}

// Global state trackers
let activeSocket: WebSocket | null = null;
let currentSocketState: SocketState = 'disconnected';
let reconnectTimer: any = null;
let heartbeatIntervalTimer: any = null;
let heartbeatWatchdogTimer: any = null;
let reconnectAttempts = 0;
let isManuallyClosed = false;
let lastHeartbeatPongTime = Date.now();

// Outbound message queue when socket is connecting/reconnecting
const outboundQueue: WebSocketMessage[] = [];
const MAX_QUEUE_SIZE = 30;

// Subscriptions
const messageListeners = new Set<(data: WebSocketMessage) => void>();
const stateListeners = new Set<(state: SocketState) => void>();

// Instant Cross-Tab BroadcastChannel Bus (works in 0ms even on Vercel/serverless without WebSockets)
const CLIENT_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
let broadcastBus: BroadcastChannel | null = null;

function ensureBroadcastBus() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastBus) {
    try {
      broadcastBus = new BroadcastChannel('twd_realtime_bus_v1');
      broadcastBus.onmessage = (event) => {
        const data = event?.data;
        if (!data || !data.type || data.__senderTab === CLIENT_INSTANCE_ID) return;
        queueMicrotask(() => {
          messageListeners.forEach((cb) => {
            try {
              cb(data);
            } catch (err) {
              console.warn('[Realtime Bus] Subscriber error:', err);
            }
          });
        });
      };
    } catch {
      broadcastBus = null;
    }
  }
  return broadcastBus;
}

export function getSocketState(): SocketState {
  return currentSocketState;
}

export function subscribeSocketState(callback: (state: SocketState) => void): () => void {
  stateListeners.add(callback);
  callback(currentSocketState);
  return () => stateListeners.delete(callback);
}

function updateState(newState: SocketState) {
  if (currentSocketState !== newState) {
    currentSocketState = newState;
    stateListeners.forEach(cb => {
      try { cb(newState); } catch {}
    });
  }
}

/**
 * Derives the optimal WebSocket URL for the current environment
 */
export function getRealtimeSocketUrl(): string {
  if (typeof window === 'undefined') return '';

  const host = window.location.host;
  if (!host) return '';

  const hostname = window.location.hostname || '';

  // In purely static client-only deployments without a custom Node.js backend
  if (
    hostname.includes('vercel.app') ||
    hostname.includes('vercel.dev') ||
    hostname.includes('netlify.app') ||
    hostname.includes('pages.dev')
  ) {
    return '';
  }

  // Cloud Run and local environments support the dedicated /ws route
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${host}/ws`;
}

/**
 * Flushes queued messages upon successful connection
 */
function flushOutboundQueue() {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) return;
  while (outboundQueue.length > 0) {
    const msg = outboundQueue.shift();
    if (msg) {
      try {
        activeSocket.send(JSON.stringify(msg));
        console.info(`[WebSocket Client] Flushed queued message: ${msg.type}`);
      } catch (err) {
        console.warn(`[WebSocket Client] Failed to flush message ${msg.type}:`, err);
        break;
      }
    }
  }
}

/**
 * Sends a real-time event to the server and all connected clients (plus instant BroadcastChannel across tabs).
 * Queues the message if the connection is currently reconnecting.
 */
export function sendRealtimeMessage(type: string, payload?: any): boolean {
  const msg: WebSocketMessage & { __senderTab?: string } = {
    type,
    payload,
    timestamp: Date.now(),
    __senderTab: CLIENT_INSTANCE_ID,
  };

  // 1. Always deliver instantly across open browser tabs/windows via BroadcastChannel (0ms latency)
  let deliveredLocally = false;
  try {
    const bus = ensureBroadcastBus();
    if (bus) {
      bus.postMessage(msg);
      deliveredLocally = true;
    }
  } catch {}

  if (!getRealtimeSocketUrl()) {
    return deliveredLocally;
  }

  const wsMsg: WebSocketMessage = {
    type,
    payload,
    timestamp: msg.timestamp,
  };

  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    try {
      activeSocket.send(JSON.stringify(wsMsg));
      return true;
    } catch (err) {
      console.warn(`[WebSocket Client] Failed to send ${type}:`, err);
    }
  }

  // Queue message for delivery once reconnected
  if (outboundQueue.length < MAX_QUEUE_SIZE) {
    outboundQueue.push(wsMsg);
  }
  return deliveredLocally;
}

let isProbingEndpoint = false;
let lastWsFailureAt = 0;

/**
 * Verifies the WebSocket broker endpoint is reachable over HTTP before opening
 * a raw WebSocket handshake during recovery, avoiding noisy browser WS failure storms
 * when DNS/network drops or Render is cold-restarting.
 */
async function probeWsEndpointReady(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('/ws', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.toLowerCase().includes('application/json')) return false;
    const data = await res.json().catch(() => null);
    return Boolean(data && data.websocket !== false);
  } catch {
    return false;
  }
}

/**
 * Connects or reconnects the WebSocket client with pre-flight reachability check & exponential backoff
 */
async function connect() {
  if (isManuallyClosed || isProbingEndpoint) return;

  // Do not attempt to establish WebSocket connections while offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    updateState('disconnected');
    return;
  }

  const url = getRealtimeSocketUrl();
  if (!url) {
    updateState('disconnected');
    return;
  }

  if (activeSocket && (activeSocket.readyState === WebSocket.OPEN || activeSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  // Cap consecutive reconnect attempts cleanly (BroadcastChannel + HTTP sync keep data fresh)
  if (reconnectAttempts >= 6) {
    updateState('disconnected');
    return;
  }

  // After any previous failure, verify DNS/TLS/proxy reachability via HTTP /ws first before calling new WebSocket()
  if (reconnectAttempts > 0) {
    isProbingEndpoint = true;
    const reachable = await probeWsEndpointReady();
    isProbingEndpoint = false;
    if (!reachable) {
      lastWsFailureAt = Date.now();
      updateState('reconnecting');
      scheduleReconnect();
      return;
    }
  }

  updateState(reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

  try {
    const ws = new WebSocket(url);
    activeSocket = ws;

    ws.onopen = () => {
      reconnectAttempts = 0;
      lastWsFailureAt = 0;
      lastHeartbeatPongTime = Date.now();
      updateState('connected');
      flushOutboundQueue();
      startHeartbeat(ws);
    };

    ws.onmessage = (event) => {
      lastHeartbeatPongTime = Date.now();
      try {
        const data = JSON.parse(event.data);

        // Handle internal heartbeats
        if (data.type === 'pong' || data.type === 'system:heartbeat') {
          return;
        }

        // Notify subscribers asynchronously to avoid blocking websocket frame pump
        queueMicrotask(() => {
          messageListeners.forEach(cb => {
            try { cb(data); } catch {
              // Ignore subscriber errors
            }
          });
        });
      } catch {
        // Non-JSON frame ignored
      }
    };

    ws.onerror = () => {
      // Quiet handler during reconnection / sleep cycles to avoid log noise
    };

    ws.onclose = () => {
      stopHeartbeat();
      activeSocket = null;
      lastWsFailureAt = Date.now();

      if (!isManuallyClosed) {
        updateState('reconnecting');
        scheduleReconnect();
      } else {
        updateState('disconnected');
      }
    };
  } catch {
    lastWsFailureAt = Date.now();
    scheduleReconnect();
  }
}

/**
 * Schedules a reconnection attempt with exponential backoff and jitter (capped at 60s, max 6 retries)
 */
function scheduleReconnect() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (isManuallyClosed) return;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    updateState('disconnected');
    return;
  }

  reconnectAttempts++;
  if (reconnectAttempts >= 6) {
    updateState('disconnected');
    return;
  }

  const backoff = Math.min(5000 * Math.pow(2, Math.min(reconnectAttempts - 1, 4)) + Math.random() * 1000, 60000);

  reconnectTimer = setTimeout(() => {
    void connect();
  }, backoff);
}

/**
 * Heartbeat & Watchdog:
 * Pings the server every 20 seconds. If no data or pong is received in 45 seconds,
 * forces reconnect to prevent half-open TCP states.
 */
function startHeartbeat(ws: WebSocket) {
  stopHeartbeat();

  // Send ping every 20s
  heartbeatIntervalTimer = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
      } catch {
        // Handled in watchdog
      }
    }
  }, 20000);

  // Watchdog checks every 10s for silence exceeding 45s
  heartbeatWatchdogTimer = setInterval(() => {
    const elapsed = Date.now() - lastHeartbeatPongTime;
    if (elapsed > 45000) {
      try {
        ws.close(4000, 'Heartbeat timeout');
      } catch {}
    }
  }, 10000);
}

function stopHeartbeat() {
  if (heartbeatIntervalTimer) clearInterval(heartbeatIntervalTimer);
  if (heartbeatWatchdogTimer) clearInterval(heartbeatWatchdogTimer);
  heartbeatIntervalTimer = null;
  heartbeatWatchdogTimer = null;
}

// Online/Offline & Visibility Handlers for instant recovery (only when WebSocket endpoint is enabled)
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (!getRealtimeSocketUrl()) return;
    if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectAttempts = 1; // Run pre-flight /ws probe before opening raw socket on network restore
      void connect();
    }
  });

  window.addEventListener('offline', () => {
    if (!getRealtimeSocketUrl()) return;
    updateState('disconnected');
  });

  document.addEventListener('visibilitychange', () => {
    if (!getRealtimeSocketUrl()) return;
    if (document.visibilityState === 'visible') {
      if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
        if (Date.now() - lastWsFailureAt < 20000) return;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        if (reconnectAttempts >= 6) reconnectAttempts = 1;
        void connect();
      }
    }
  });
}

/**
 * Initializes or binds to the global resilient WebSocket stream
 */
export function initRealtimeSocket(onMessage: (data: WebSocketMessage) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  isManuallyClosed = false;
  ensureBroadcastBus();
  messageListeners.add(onMessage);

  // If not currently connected or connecting, start connection
  if (!activeSocket || activeSocket.readyState === WebSocket.CLOSED) {
    void connect();
  }

  return () => {
    messageListeners.delete(onMessage);
    // If no more listeners remain, keep connection open in background for seamless app navigation
  };
}

/**
 * Force reconnect manually
 */
export function forceReconnectSocket() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (activeSocket) {
    try { activeSocket.close(1000, 'User manual reconnect'); } catch {}
  }
  reconnectAttempts = 0;
  isManuallyClosed = false;
  connect();
}
