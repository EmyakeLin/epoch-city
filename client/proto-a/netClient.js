/**
 * Epoch City Prototype A — WebSocket Multiplayer Client (`client/proto-a/netClient.js`).
 *
 * Adaptive `ws://` / `wss://` same-origin transport with room (`?room=`) & nickname (`name`)
 * persistence, automatic reconnect, and strongly-typed command emitters.
 */

const NAME_STORAGE_KEY = 'epoch_city_player_name';
const DEFAULT_ROOM_ID = 'main';
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 8000;

function readInitialRoomId() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('room') || '').trim();
    return raw || DEFAULT_ROOM_ID;
  } catch {
    return DEFAULT_ROOM_ID;
  }
}

function readInitialPlayerName() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('name') || '').trim();
    if (fromQuery) {
      localStorage.setItem(NAME_STORAGE_KEY, fromQuery.slice(0, 18));
      return fromQuery.slice(0, 18);
    }
    const stored = (localStorage.getItem(NAME_STORAGE_KEY) || '').trim();
    if (stored) return stored.slice(0, 18);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  const generated = `指挥官-${Math.floor(100 + Math.random() * 900)}`;
  try {
    localStorage.setItem(NAME_STORAGE_KEY, generated);
  } catch {
    // Ignore storage access errors
  }
  return generated;
}

export class NetClient {
  /**
   * @param {Object} [callbacks]
   * @param {(msg: Object) => void} [callbacks.onWelcome]
   * @param {(snapshot: Object, events: Array) => void} [callbacks.onState]
   * @param {(connected: boolean, info?: Object) => void} [callbacks.onStatus]
   * @param {(message: string, raw?: Object) => void} [callbacks.onError]
   */
  constructor(callbacks = {}) {
    this.onWelcome = callbacks.onWelcome || null;
    this.onState = callbacks.onState || null;
    this.onStatus = callbacks.onStatus || null;
    this.onError = callbacks.onError || null;

    this.roomId = readInitialRoomId();
    this.playerName = readInitialPlayerName();
    this.myFactionId = null;

    this._ws = null;
    this._closedByUser = false;
    this._reconnectTimer = null;
    this._reconnectDelayMs = INITIAL_RECONNECT_MS;
    this._connected = false;
  }

  getRoomId() {
    return this.roomId;
  }

  getPlayerName() {
    return this.playerName;
  }

  getMyFactionId() {
    return this.myFactionId;
  }

  setPlayerName(name) {
    const cleaned = String(name || '').trim().slice(0, 18);
    if (!cleaned) return this.playerName;
    this.playerName = cleaned;
    try {
      localStorage.setItem(NAME_STORAGE_KEY, cleaned);
    } catch {
      // Ignore storage errors
    }
    if (this.isConnected() && this.myFactionId) {
      this.joinFaction(this.myFactionId, cleaned);
    }
    return this.playerName;
  }

  getInviteUrl() {
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomId);
    url.searchParams.delete('name');
    return url.toString();
  }

  isConnected() {
    return Boolean(this._ws && this._ws.readyState === WebSocket.OPEN);
  }

  buildWsUrl() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const query = new URLSearchParams({
      room: this.roomId,
      name: this.playerName,
    });
    return `${proto}//${window.location.host}/ws?${query.toString()}`;
  }

  connect() {
    this._closedByUser = false;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._ws && (this._ws.readyState === WebSocket.OPEN || this._ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const wsUrl = this.buildWsUrl();
    let socket;
    try {
      socket = new WebSocket(wsUrl);
    } catch (err) {
      this._scheduleReconnect();
      if (this.onError) this.onError('无法建立联机连接', err);
      return;
    }
    this._ws = socket;

    socket.addEventListener('open', () => {
      if (this._ws !== socket) return;
      this._connected = true;
      this._reconnectDelayMs = INITIAL_RECONNECT_MS;
      if (this.onStatus) {
        this.onStatus(true, { roomId: this.roomId, playerName: this.playerName });
      }
      if (this.myFactionId) {
        this.joinFaction(this.myFactionId, this.playerName);
      }
    });

    socket.addEventListener('message', (evt) => {
      if (this._ws !== socket) return;
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      this._handleMessage(msg);
    });

    socket.addEventListener('close', () => {
      if (this._ws !== socket) return;
      const wasConnected = this._connected;
      this._connected = false;
      this._ws = null;
      if (this.onStatus) {
        this.onStatus(false, { wasConnected, roomId: this.roomId });
      }
      if (!this._closedByUser) {
        this._scheduleReconnect();
      }
    });

    socket.addEventListener('error', () => {
      // Close event handles reconnect cleanly
    });
  }

  disconnect() {
    this._closedByUser = true;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._ws) {
      try {
        this._ws.close();
      } catch {
        // Ignore close errors
      }
      this._ws = null;
    }
    this._connected = false;
  }

  _scheduleReconnect() {
    if (this._closedByUser || this._reconnectTimer) return;
    const delay = this._reconnectDelayMs;
    this._reconnectDelayMs = Math.min(MAX_RECONNECT_MS, Math.round(this._reconnectDelayMs * 1.5));
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect();
    }, delay);
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    const type = msg.type;

    if (type === 'welcome' || type === 'joined') {
      if (msg.roomId) this.roomId = String(msg.roomId);
      if (msg.factionId !== undefined) this.myFactionId = msg.factionId || null;
      if (msg.playerName) this.playerName = String(msg.playerName);
      if (this.onWelcome) this.onWelcome(msg);
      if (msg.snapshot && this.onState) {
        this.onState(msg.snapshot, msg.events || []);
      }
      return;
    }

    if (type === 'state' || type === 'snapshot') {
      const snapshot = msg.snapshot || msg;
      if (snapshot.roomId) this.roomId = String(snapshot.roomId);
      if (msg.myFactionId !== undefined) this.myFactionId = msg.myFactionId || null;
      if (this.onState) this.onState(snapshot, msg.events || snapshot.events || []);
      return;
    }

    if (type === 'error' || type === 'denied' || type === 'rejected') {
      const text = msg.message || msg.reason || msg.error || '操作被服务端拒绝';
      if (this.onError) this.onError(String(text), msg);
    }
  }

  send(payload) {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this._ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  joinFaction(factionId, playerName = this.playerName) {
    const cleanName = String(playerName || this.playerName || '').trim().slice(0, 18) || this.playerName;
    this.playerName = cleanName;
    return this.send({
      type: 'join',
      factionId,
      playerName: cleanName,
      roomId: this.roomId,
    });
  }

  toggleFactionAi(factionId) {
    return this.send({
      type: 'toggleFactionAi',
      factionId,
    });
  }

  useSlot(agentId, slotIndex) {
    const slot = slotIndex === 1 ? 1 : 0;
    return this.send({
      type: 'useSlot',
      agentId,
      slot,
      slotIndex: slot,
    });
  }

  setTactic(factionId, tactic) {
    return this.send({
      type: 'setTactic',
      factionId,
      tactic,
    });
  }

  castOperation(cardType, agentIds, target = null) {
    return this.send({
      type: 'castOperation',
      cardType,
      agentIds: Array.isArray(agentIds) ? agentIds : [],
      target,
    });
  }

  collectDrop(agentId, dropId) {
    return this.send({
      type: 'collectDrop',
      agentId,
      dropId,
    });
  }

  redeploy(agentId, target = null) {
    return this.send({
      type: 'redeploy',
      agentId,
      target,
    });
  }

  treat(agentId) {
    return this.send({
      type: 'treat',
      agentId,
    });
  }

  triggerSkirmish(mode) {
    return this.send({
      type: 'triggerSkirmish',
      mode,
    });
  }

  setTimeOfDay(hour, speed) {
    return this.send({
      type: 'setTimeOfDay',
      hour,
      timeOfDay: hour,
      speed,
    });
  }

  togglePause() {
    return this.send({
      type: 'togglePause',
    });
  }

  setZoneTactic(zoneId, tactic) {
    return this.send({
      type: 'setZoneTactic',
      zoneId,
      tactic,
    });
  }

  setCustomTactics(rules) {
    return this.send({
      type: 'setCustomTactics',
      rules: Array.isArray(rules) ? rules : [],
    });
  }

  facilityAction(facilityId, actionId, agentId = null) {
    return this.send({
      type: 'facilityAction',
      facilityId,
      actionId,
      agentId,
    });
  }

  rerollFacility(facilityId) {
    return this.send({
      type: 'rerollFacility',
      facilityId,
    });
  }

  rematch(mode = 'city', seed = null) {
    return this.send({
      type: 'rematch',
      mode,
      seed,
    });
  }
}
