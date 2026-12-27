// Lightweight per-user Server-Sent Events (SSE) broadcaster
const clientsByUser = new Map();

export function addSseClient(userId, res) {
  const key = String(userId);
  if (!clientsByUser.has(key)) clientsByUser.set(key, new Set());
  clientsByUser.get(key).add(res);

  return () => {
    const set = clientsByUser.get(key);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) clientsByUser.delete(key);
  };
}

export function emitUserEvent(userId, eventName, payload = {}) {
  const set = clientsByUser.get(String(userId));
  if (!set || set.size === 0) return;

  const data = JSON.stringify(payload);
  const frame = `event: ${eventName}\ndata: ${data}\n\n`;

  for (const res of set) {
    try {
      res.write(frame);
    } catch {
      set.delete(res);
    }
  }
}

export function getActiveClientCount() {
  let count = 0;
  for (const set of clientsByUser.values()) count += set.size;
  return count;
}
