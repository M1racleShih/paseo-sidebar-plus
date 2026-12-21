import type { PreviewRequest, PreviewResult } from "./host-preview";

export const ALL = "all";
const CHANNEL = Symbol.for("sidebar-plus.hosts.v1");

interface Member {
  readonly token: number;
  hostId: string | null;
  failed: boolean;
}

interface ReadRequest {
  version: 1;
  hostId: string;
  token: number;
  generation: number;
  request: PreviewRequest;
  reply(value: PreviewResult | null): void;
}

export interface Channel {
  readonly version: 1;
  readonly members: Map<number, Member>;
  readonly listeners: Set<() => void>;
  readonly readers: Set<(message: ReadRequest) => void>;
  serial: number;
  tick: number;
  generation: number;
  owner: number | null;
  selected: string | null;
  saving: number | null;
  retry: number;
  online: Set<string>;
  persisting: boolean;
  deviceError: boolean;
}

export function createChannel(): Channel {
  return {
    version: 1, members: new Map(), listeners: new Set(), readers: new Set(),
    serial: 0, tick: 0, generation: 0, owner: null, selected: null, saving: null, retry: 0,
    online: new Set(), persisting: false, deviceError: false,
  };
}

/** Shared only by Sidebar+ instances in this client runtime. No client, generic RPC, settings document or write handler is published. */
export function sharedChannel(): Channel {
  const root: typeof globalThis & { [CHANNEL]?: Channel } = globalThis;
  return root[CHANNEL] ??= createChannel();
}

export function notify(channel: Channel) {
  channel.tick++;
  for (const listener of [...channel.listeners]) listener();
}

export function subscribe(channel: Channel, listener: () => void) {
  channel.listeners.add(listener);
  return () => { channel.listeners.delete(listener); };
}

export function memberFor(channel: Channel, hostId: string) {
  // A reloaded instance may finish identifying before the old one's cleanup runs.
  let match: Member | undefined;
  for (const member of channel.members.values()) {
    if (member.hostId === hostId && !member.failed) match = member;
  }
  return match;
}

export function selectScope(channel: Channel, selected: string) {
  if (channel.saving !== null || channel.selected === selected) return;
  channel.selected = selected;
  channel.generation++;
  notify(channel);
}

/** Device settings belong to the installation ID. A pending write may outlive its original provider. */
export async function persistScope(channel: Channel, token: number, save: (selected: string) => Promise<boolean>) {
  if (channel.owner !== token || !channel.selected || channel.persisting || channel.deviceError) return;
  channel.persisting = true;
  try {
    channel.deviceError = !(await save(channel.selected));
  } catch {
    channel.deviceError = true;
  } finally {
    channel.persisting = false;
    if (!channel.members.size) {
      channel.selected = null;
      channel.deviceError = false;
    }
    notify(channel);
  }
}

export function requestRetry(channel: Channel) {
  channel.retry++;
  notify(channel);
}

export function isCurrentHost(channel: Channel, hostId: string, token: number, generation: number, readOnly: boolean) {
  return channel.version === 1 && channel.online.has(hostId) && channel.generation === generation &&
    channel.selected === (readOnly ? ALL : hostId) && memberFor(channel, hostId)?.token === token &&
    (readOnly || channel.owner === token);
}

/** Acquired synchronously before awaiting the first mutation. Selection cannot change while held. */
export async function withWriteLock<T>(channel: Channel, token: number, write: () => Promise<T>): Promise<T> {
  if (channel.saving !== null || channel.owner !== token) throw new Error("Sidebar+ is busy");
  channel.saving = token;
  notify(channel);
  try {
    return await write();
  } finally {
    if (channel.saving === token) {
      channel.saving = null;
      notify(channel);
    }
  }
}

interface Instance {
  identify(): Promise<string>;
  register(token: number): () => void;
  read(request: PreviewRequest): Promise<PreviewResult>;
}

/** A peer can only register its own view, and only read its own projection. */
export function join(channel: Channel, instance: Instance) {
  if (channel.version !== 1) throw new Error("Incompatible Sidebar+ protocol");
  const token = ++channel.serial;
  const member: Member = { token, hostId: null, failed: false };
  channel.members.set(token, member);
  let alive = true;
  let attempt = 0;
  let retry = channel.retry;
  let removeView: (() => void) | undefined;

  async function identify() {
    const current = ++attempt;
    try {
      const id = await instance.identify();
      if (!alive || attempt !== current) return;
      if (!id || id === ALL) throw new Error("Missing host identity");
      member.hostId = id;
      member.failed = false;
    } catch {
      if (!alive || attempt !== current) return;
      member.failed = true;
    }
    notify(channel);
  }

  const onChange = () => {
    if (!alive) return;
    if (retry !== channel.retry) {
      retry = channel.retry;
      if (!member.hostId || member.failed) void identify();
    }
    // Reuse the same shell for All so its in-memory query stays private to a single bundle.
    const first = [...channel.members.values()].find((peer) => !peer.failed);
    const target = channel.selected === ALL
      ? first
      : channel.selected && channel.online.has(channel.selected) && memberFor(channel, channel.selected);
    const desired = target || channel.members.get(channel.owner ?? -1) || first;
    if (desired === member && !removeView) {
      // Never create an empty catalog between providers. Retain the shell if the target fails.
      try {
        removeView = instance.register(token);
      } catch {
        if (!member.failed) {
          member.failed = true;
          notify(channel);
        }
        return;
      }
      channel.owner = token;
      channel.generation++;
      notify(channel);
    } else if (removeView && channel.owner !== token) {
      const remove = removeView;
      removeView = undefined;
      remove();
    }
  };
  const unsubscribe = subscribe(channel, onChange);
  const onRead = (message: ReadRequest) => {
    const current = () => alive && message.version === 1 && message.token === token &&
      member.hostId === message.hostId && isCurrentHost(channel, message.hostId, token, message.generation, true);
    if (!current()) return;
    void instance.read(message.request).then(
      (result) => { if (current()) message.reply(result); },
      () => { if (current()) message.reply(null); },
    );
  };
  channel.readers.add(onRead);
  onChange();
  void identify();
  return () => {
    if (!alive) return;
    alive = false;
    unsubscribe();
    channel.readers.delete(onRead);
    channel.members.delete(token);
    if (channel.owner === token) {
      channel.owner = null;
      channel.generation++;
    }
    if (channel.saving === token) channel.saving = null;
    notify(channel);
    removeView?.();
    if (!channel.members.size) {
      // During a reload the next provider must not seed its selection from the pre-save cache.
      if (!channel.persisting) channel.selected = null;
      channel.online.clear();
      channel.deviceError = false;
    }
  };
}

/** Only the mounted All panel keeps a reply. Late results cannot repopulate a different generation. */
export function requestPreview(
  channel: Channel,
  hostId: string,
  token: number,
  generation: number,
  request: PreviewRequest,
  receive: (value: PreviewResult | null) => void,
) {
  let pending = true;
  const cancel = () => {
    pending = false;
    clearTimeout(timeout);
  };
  const reply = (result: PreviewResult | null) => {
    if (!pending) return;
    cancel();
    if (isCurrentHost(channel, hostId, token, generation, true)) receive(result);
  };
  const timeout = setTimeout(() => reply(null), 15_000);
  const message: ReadRequest = { version: 1, hostId, token, generation, request, reply };
  for (const reader of [...channel.readers]) reader(message);
  return cancel;
}
