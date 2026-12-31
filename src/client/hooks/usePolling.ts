import { watchTasks } from "./task-feed";
import { useEffect, useRef } from "react";
import { api } from "../api";
import type { Task } from "../../shared/types";
import { terminalStatuses } from "../task-ui";

/** 轮询未完成的任务，直到进入终态 */
export function usePolling(task: Task | null, setTasks: React.Dispatch<React.SetStateAction<Task[]>>) {
  useEffect(() => {
    if (!task || terminalStatuses.includes(task.status)) return;
    let disposed = false;
    let inFlight = false;
    const timer = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void api.task(task.id).then((updated) => {
        if (disposed) return;
        setTasks((current) => {
          const index = current.findIndex((item) => item.id === updated.id);
          if (index < 0 || JSON.stringify(current[index]) === JSON.stringify(updated)) return current;
          // 较慢的旧请求不能把已完成的任务覆盖成进行中。
          if (terminalStatuses.includes(current[index]!.status) && !terminalStatuses.includes(updated.status)) return current;
          const next = current.slice();
          next[index] = updated;
          return next;
        });
      }).catch(() => undefined).finally(() => { inFlight = false; });
    }, 1800);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [task?.id, task?.status, setTasks]);
}

/** 订阅公共任务事件；重连和新任务加入时补查，断线时低频兜底。 */
export function usePublicTaskEvents(tasks: Task[], setTasks: React.Dispatch<React.SetStateAction<Task[]>>) {
  const pendingIds = tasks.filter((task) => !terminalStatuses.includes(task.status)).map((task) => task.id).sort().join(",");
  const subscription = useRef<ReturnType<typeof watchTasks> | null>(null);
  useEffect(() => {
    const sub = watchTasks({
      ids: new Set(), publicMcp: true,
      receive(task) {
        setTasks(current => {
          const index = current.findIndex(item => item.id === task.id);
          if (index < 0) return task.viaMcp && task.origin !== "upload" ? [task, ...current] : current;
          const old = current[index]!;
          if (terminalStatuses.includes(old.status) && !terminalStatuses.includes(task.status)) return current;
          if (JSON.stringify(old) === JSON.stringify(task)) return current;
          const next = current.slice();
          next[index] = task;
          return next;
        });
      },
    });
    subscription.current = sub;
    return () => { subscription.current = null; sub.dispose(); };
  }, [setTasks]);
  useEffect(() => {
    subscription.current?.update(new Set(pendingIds ? pendingIds.split(",") : []));
  }, [pendingIds, setTasks]);
}
