import { useEffect, useRef, useState, useCallback } from 'react';
import { getWsUrl } from '../lib/api';

const MOCK_STREAM_POOL = [
  { severity: 'critical', title: 'Gateway Spike', message: 'Detected 4.1x anomalous burst on /api/auth/login from rotating ASNs' },
  { severity: 'high', title: 'Latency Drift', message: 'P95 inference latency crossed 760ms in ap-south-1 worker pool' },
  { severity: 'info', title: 'Auto-Scale', message: 'Provisioned 2 warm replicas cleanly — queue depth normalizing' },
  { severity: 'success', title: 'Rule Verified', message: 'Automated HMAC validation blocked 8 unsigned webhook payloads' },
  { severity: 'medium', title: 'Cost Alert', message: 'Off-peak idle compute detected; projected $390/mo optimization available' },
];

export function useLiveFeed({ mockMode = false, paused = false } = {}) {
  const [events, setEvents] = useState([]);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const pushEvent = useCallback((evt) => {
    if (pausedRef.current) return;
    setEvents((prev) => [{ id: `${Date.now()}-${Math.random()}`, ...evt }, ...prev].slice(0, 60));
  }, []);

  useEffect(() => {
    if (mockMode) {
      setConnected(false);
      const timer = setInterval(() => {
        const sample = MOCK_STREAM_POOL[Math.floor(Math.random() * MOCK_STREAM_POOL.length)];
        pushEvent({ ...sample, type: 'mock-stream', timestamp: new Date().toISOString() });
      }, 4500);
      return () => clearInterval(timer);
    }

    let closed = false;
    let reconnectTimer = null;

    const connect = () => {
      try {
        const ws = new WebSocket(getWsUrl('/ws/live'));
        wsRef.current = ws;

        ws.onopen = () => setConnected(true);
        ws.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data);
            if (data.type !== 'pong') pushEvent(data);
          } catch {}
        };
        ws.onclose = () => {
          setConnected(false);
          if (!closed) reconnectTimer = setTimeout(connect, 3000);
        };
        ws.onerror = () => ws.close();
      } catch {
        setConnected(false);
      }
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [mockMode, pushEvent]);

  const triggerLocalMockEvent = useCallback(() => {
    const sample = MOCK_STREAM_POOL[Math.floor(Math.random() * MOCK_STREAM_POOL.length)];
    pushEvent({ ...sample, type: 'simulated', timestamp: new Date().toISOString() });
  }, [pushEvent]);

  const clearEvents = useCallback(() => setEvents([]), []);

  return { events, connected, triggerLocalMockEvent, clearEvents };
}
