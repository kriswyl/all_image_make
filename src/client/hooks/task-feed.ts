import type { Task } from "../../shared/types";
import { api } from "../api";

type Watch = {
  ids: Set<string>;
  receive: (task: Task) => void;
  missing?: (id: string) => void;
  publicMcp?: boolean;
  recoveryOnly?: boolean;
};

// One public stream per WebView. Library/chat streams have different access rules.
export function createTaskFeed(client: Pick<typeof api, "task" | "openTaskStream">) {
  const watches = new Set<Watch>();
  const queue = new Set<string>();
  const pending = new Map<string, { stale: boolean }>();
  let close: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let connected = false;
  let generation = 0;

  function deliver(task: Task, fromStream = false) {
    for (const watch of watches) {
      if (watch.ids.has(task.id) || (fromStream && watch.publicMcp && task.viaMcp && task.origin !== "upload")) {
        watch.receive(task);
      }
    }
  }

  function drain() {
    while (queue.size && pending.size < 4) {
      const id = queue.values().next().value!;
      queue.delete(id);
      if (![...watches].some(w => w.ids.has(id))) continue;
      const read = { stale: false };
      pending.set(id, read);
      void client.task(id).then(task => {
        if (!read.stale) deliver(task);
      }, error => {
        if (!read.stale && error?.status === 404) {
          for (const w of watches) if (w.ids.has(id)) w.missing?.(id);
        }
      }).finally(() => {
        if (pending.get(id) === read) pending.delete(id);
        drain();
      });
    }
  }

  function sync(ids: Iterable<string>) {
    for (const id of ids) if (!pending.has(id)) queue.add(id);
    drain();
  }

  function start() {
    const epoch = ++generation;
    if (typeof EventSource !== "undefined") {
      close = client.openTaskStream({
        onTask(task) {
          if (epoch !== generation) return;
          const read = pending.get(task.id);
          if (read) read.stale = true;
          queue.delete(task.id);
          deliver(task, true);
        },
        onOpen() {
          if (epoch !== generation) return;
          connected = true;
          for (const w of watches) sync(w.ids);
        },
        onError() { if (epoch === generation) connected = false; },
      });
    }
    let tick = 0;
    timer = setInterval(() => {
      tick++;
      // Slow reconciliation also covers missed notifications and legacy records.
      for (const w of watches) {
        if (w.recoveryOnly && connected) continue;
        if (tick % 15 === 0 || (!connected && !w.recoveryOnly)) sync(w.ids);
      }
    }, 2000);
  }

  return (watch: Watch) => {
    watches.add(watch);
    if (watches.size === 1) start();
    sync(watch.ids);
    return {
      update(ids: Set<string>) {
        const before = watch.ids;
        watch.ids = ids;
        sync([...ids].filter(id => !before.has(id)));
      },
      dispose() {
        if (!watches.delete(watch) || watches.size) return;
        generation++;
        clearInterval(timer);
        close?.();
        close = undefined;
        connected = false;
        queue.clear();
        for (const read of pending.values()) read.stale = true;
        pending.clear();
      },
    };
  };
}

export const watchTasks = createTaskFeed(api);
