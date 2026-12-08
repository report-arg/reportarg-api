const HEARTBEAT_INTERVAL_MS = 25000;

/**
 * Gestor en memoria de conexiones Server-Sent Events (SSE) por usuario.
 * Soporta múltiples pestañas/dispositivos simultáneos por id_usuario.
 */
class SseManager {
  constructor() {
    /** @type {Map<number, Set<import('express').Response>>} */
    this.clients = new Map();
  }

  /**
   * Registra una respuesta HTTP como stream SSE para el usuario autenticado.
   * Envía evento inicial `connected` y configura heartbeat cada 25s.
   */
  addClient(userId, res) {
    const uid = Number(userId);
    if (!uid || !res) return () => {};

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    if (!this.clients.has(uid)) {
      this.clients.set(uid, new Set());
    }
    this.clients.get(uid).add(res);

    this.writeEvent(res, 'connected', { userId: uid, ts: new Date().toISOString() });

    const heartbeat = setInterval(() => {
      if (res.writableEnded) {
        this.removeClient(uid, res);
        clearInterval(heartbeat);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        this.removeClient(uid, res);
        clearInterval(heartbeat);
      }
    }, HEARTBEAT_INTERVAL_MS);

    if (typeof heartbeat.unref === 'function') {
      heartbeat.unref();
    }

    const cleanup = () => {
      clearInterval(heartbeat);
      this.removeClient(uid, res);
    };

    res.on('close', cleanup);
    res.on('error', cleanup);

    return cleanup;
  }

  removeClient(userId, res) {
    const uid = Number(userId);
    const set = this.clients.get(uid);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) {
      this.clients.delete(uid);
    }
  }

  writeEvent(res, event, data) {
    if (!res || res.writableEnded) return false;
    try {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Emite un evento SSE a todas las pestañas activas de un usuario.
   */
  emitToUser(userId, event, data) {
    const uid = Number(userId);
    const set = this.clients.get(uid);
    if (!set || set.size === 0) return 0;

    let sent = 0;
    for (const res of Array.from(set)) {
      if (this.writeEvent(res, event, data)) {
        sent += 1;
      } else {
        this.removeClient(uid, res);
      }
    }
    return sent;
  }

  emitNotification(userId, notification) {
    return this.emitToUser(userId, 'notification', notification);
  }

  emitNotificationUpdated(userId, notification) {
    return this.emitToUser(userId, 'notification_updated', notification);
  }

  emitUnreadCount(userId, noLeidas) {
    return this.emitToUser(userId, 'unread_count', { noLeidas: Number(noLeidas) || 0 });
  }

  getActiveConnectionsCount(userId = null) {
    if (userId !== null && userId !== undefined) {
      return this.clients.get(Number(userId))?.size || 0;
    }
    let total = 0;
    for (const set of this.clients.values()) {
      total += set.size;
    }
    return total;
  }
}

module.exports = new SseManager();
