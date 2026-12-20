import { useEffect } from "preact/hooks";

type Listener = (data: unknown) => void;

/**
 * One shared EventSource for the whole app. The browser reconnects it
 * automatically; listeners subscribe per event name.
 */
class ServerEventHub {
  private source: EventSource | null = null;
  private readonly listeners = new Map<string, Set<Listener>>();

  subscribe(eventName: string, listener: Listener): () => void {
    this.ensureConnected();
    let listeners = this.listeners.get(eventName);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(eventName, listeners);
      this.source?.addEventListener(eventName, (event) =>
        this.dispatch(eventName, event as MessageEvent),
      );
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  private ensureConnected(): void {
    if (this.source) return;
    this.source = new EventSource("/api/events");
  }

  private dispatch(eventName: string, event: MessageEvent): void {
    const data = event.data ? (JSON.parse(event.data as string) as unknown) : null;
    for (const listener of this.listeners.get(eventName) ?? []) listener(data);
  }
}

const hub = new ServerEventHub();

export function useServerEvent<Payload>(
  eventName: string,
  listener: (payload: Payload) => void,
): void {
  useEffect(() => hub.subscribe(eventName, listener as Listener), [eventName, listener]);
}
