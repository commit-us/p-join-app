// In-process SSE invalidation bus. PostgreSQL remains the source of truth;
// clients always catch up through the existing paginated message API.
export function createChatEventBus() {
  const clients = new Map();
  return {
    subscribe(userId, response) {
      let listeners = clients.get(userId);
      if (!listeners) clients.set(userId, (listeners = new Set()));
      listeners.add(response);
      const heartbeat = setInterval(() => {
        if (!response.destroyed) response.write(": keep-alive\n\n");
      }, 20_000);
      // Renew authentication periodically instead of retaining an expired session forever.
      const expiry = setTimeout(() => response.end(), 60_000);
      response.on("close", () => {
        clearInterval(heartbeat);
        clearTimeout(expiry);
        listeners.delete(response);
        if (!listeners.size) clients.delete(userId);
      });
      response.write(": connected\n\n");
    },
    publish(userId) {
      for (const response of clients.get(userId) ?? []) {
        if (!response.destroyed && !response.write("event: chat.changed\ndata: {}\n\n")) response.end();
      }
    },
  };
}
