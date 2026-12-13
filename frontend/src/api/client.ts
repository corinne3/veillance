import type { RoomEvent, RoomState, ScenarioName } from '../types';
import {
  normalizeEvent,
  normalizeRoom,
  type PatientResponsePayload,
  type WsServerMessage,
} from './contract';

export type DataMode = 'auto' | 'mock' | 'live';
export type ConnectionMode = 'simulated' | 'live' | 'rejeu_degrade';

export interface BackendUpdate {
  rooms?: RoomState[];
  room?: RoomState;
  events?: RoomEvent[];
  event?: RoomEvent;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';
const CONFIGURED_WS_URL = import.meta.env.VITE_WS_URL as string | undefined;
const DATA_MODE = ((import.meta.env.VITE_DATA_MODE as DataMode | undefined) ?? 'auto') as DataMode;

function buildWsUrl(): string {
  if (CONFIGURED_WS_URL) return CONFIGURED_WS_URL;
  if (API_BASE.startsWith('http')) {
    return `${API_BASE.replace(/^http/, 'ws')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class VigilanceApiClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private wasConnected = false;
  private disposed = false;
  private onUpdate: (update: BackendUpdate) => void;
  private onStatus: (connected: boolean, lost: boolean) => void;

  constructor(
    onUpdate: (update: BackendUpdate) => void,
    onStatus: (connected: boolean, lost: boolean) => void
  ) {
    this.onUpdate = onUpdate;
    this.onStatus = onStatus;
  }

  async init() {
    if (DATA_MODE === 'mock' || typeof window === 'undefined') {
      this.onStatus(false, false);
      return;
    }

    // Probe REST en mode silencieux pour éviter des erreurs WS inutiles si le back est absent
    const rooms = await this.fetchRooms();
    if (rooms && rooms.length > 0) {
      this.onUpdate({ rooms });
      const events = await this.fetchEvents();
      if (events) {
        this.onUpdate({ events });
      }
      this.connectWs();
    } else if (DATA_MODE === 'live') {
      this.connectWs();
    }
  }

  connectWs() {
    if (this.disposed || typeof window === 'undefined' || !('WebSocket' in window)) return;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;

    try {
      const ws = new WebSocket(buildWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.wasConnected = true;
        this.onStatus(true, false);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as WsServerMessage;
          const update: BackendUpdate = {};
          if (Array.isArray(msg.rooms)) {
            update.rooms = msg.rooms.map(normalizeRoom);
          }
          if (msg.room) {
            update.room = normalizeRoom(msg.room);
          }
          if (Array.isArray(msg.events)) {
            update.events = msg.events.map(normalizeEvent);
          }
          if (msg.event) {
            update.event = normalizeEvent(msg.event);
          }
          this.onUpdate(update);
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        // Handled in onclose
      };

      ws.onclose = () => {
        this.ws = null;
        this.onStatus(false, this.wasConnected);
        if (!this.disposed && (this.wasConnected || DATA_MODE === 'live')) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.onStatus(false, this.wasConnected);
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWs();
    }, 3000);
  }

  dispose() {
    this.disposed = true;
    this.wasConnected = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T | null> {
    if (DATA_MODE === 'mock') return null;
    try {
      const res = await fetch(`${API_BASE}${path}`, init);
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }

  async fetchRooms(): Promise<RoomState[] | null> {
    const data = await this.requestJson<unknown>('/api/rooms');
    if (Array.isArray(data)) return data.map(normalizeRoom);
    return null;
  }

  async fetchEvents(): Promise<RoomEvent[] | null> {
    const data = await this.requestJson<unknown>('/api/events');
    if (Array.isArray(data)) return data.map(normalizeEvent);
    return null;
  }

  confirmAlert(room: string, eventId?: string) {
    if (eventId) {
      return this.requestJson(`/api/events/${encodeURIComponent(eventId)}/confirm`, {
        method: 'POST',
      });
    }
    return this.requestJson(`/api/rooms/${encodeURIComponent(room)}/confirm`, {
      method: 'POST',
    });
  }

  dismissAlert(room: string, eventId?: string) {
    if (eventId) {
      return this.requestJson(`/api/events/${encodeURIComponent(eventId)}/dismiss`, {
        method: 'POST',
      });
    }
    return this.requestJson(`/api/rooms/${encodeURIComponent(room)}/dismiss`, {
      method: 'POST',
    });
  }

  markVisited(room: string) {
    return this.requestJson(`/api/rooms/${encodeURIComponent(room)}/visit`, {
      method: 'POST',
    });
  }

  triggerCall(room: string) {
    return this.requestJson(`/api/rooms/${encodeURIComponent(room)}/call`, {
      method: 'POST',
    });
  }

  sendPatientResponse(room: string, payload: PatientResponsePayload) {
    return this.requestJson(
      `/api/rooms/${encodeURIComponent(room)}/patient-response`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  triggerScenario(name: ScenarioName) {
    return this.requestJson(`/api/demo/scenario/${encodeURIComponent(name)}`, {
      method: 'POST',
    });
  }
}
