
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/" && url.pathname !== "/api/chat") {
      return new Response("Not Found", { status: 404 });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({
        service: "N62-Casic Chat",
        status: "online",
        endpoint: "/api/chat"
      });
    }

    const id = env.CHAT_ROOM.idFromName("global-room");
    const room = env.CHAT_ROOM.get(id);

    return room.fetch(request);
  }
};

export class ChatRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);

    const stored = await this.ctx.storage.list({
      prefix: "msg:",
      reverse: true,
      limit: 50
    });

    const messages = [...stored.values()].reverse();

    server.send(JSON.stringify({
      type: "history",
      messages
    }));

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  async webSocketMessage(socket, rawMessage) {
    let data;

    try {
      data = JSON.parse(rawMessage);
    } catch {
      return;
    }

    if (data.type !== "chat") return;

    const name = String(data.name || "Игрок")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 20) || "Игрок";

    const message = String(data.text || "").trim().slice(0, 300);

    if (!message) return;

    // Простое ограничение частоты отправки.
    const now = Date.now();
    const last = this.lastSent?.get(socket) || 0;

    if (!this.lastSent) this.lastSent = new WeakMap();

    if (now - last < 700) return;

    this.lastSent.set(socket, now);

    const savedMessage = {
      name,
      text: message,
      time: now
    };

    const key = "msg:" + String(now).padStart(16, "0")
      + ":" + crypto.randomUUID();

    await this.ctx.storage.put(key, savedMessage);

    // Оставляем только последние 50 сообщений.
    const stored = await this.ctx.storage.list({
      prefix: "msg:",
      reverse: true
    });

    const oldKeys = [...stored.keys()].slice(50);

    if (oldKeys.length) {
      await this.ctx.storage.delete(oldKeys);
    }

    // Рассылаем сообщение всем участникам комнаты.
    const payload = JSON.stringify({
      type: "message",
      ...savedMessage
    });

    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Проблемное соединение пропускаем.
      }
    }
  }

  async webSocketClose(socket) {
    // Cloudflare автоматически закрывает соединение.
  }

  async webSocketError(socket) {
    // Ошибки соединения не останавливают комнату.
  }
}
