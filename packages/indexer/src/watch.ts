import chokidar from "chokidar";
import { resolve } from "node:path";
import { WorkspaceService } from "./workspace-service.js";

export interface WatchOptions {
  debounceMs?: number;
  onEvent?: (msg: string) => void;
}

export async function watchWorkspace(
  rootPath: string,
  opts: WatchOptions = {},
): Promise<() => Promise<void>> {
  const debounceMs = opts.debounceMs ?? 150;
  const svc = new WorkspaceService(rootPath);
  await svc.init();

  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;

  const runIndex = async () => {
    if (pending) return;
    pending = true;
    try {
      opts.onEvent?.("Re-indexing...");
      const result = await svc.fullScan({ force: false });
      opts.onEvent?.(
        `Indexed ${result.filesUpserted} files, ${result.symbolsWritten} symbols`,
      );
    } catch (e) {
      opts.onEvent?.(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      pending = false;
    }
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void runIndex(), debounceMs);
  };

  const watcher = chokidar.watch(resolve(rootPath), {
    ignored: [
      /(^|[/\\])\../,
      /node_modules/,
      /\.codemap/,
      /dist/,
      /build/,
    ],
    persistent: true,
    ignoreInitial: true,
  });

  watcher.on("add", schedule);
  watcher.on("change", schedule);
  watcher.on("unlink", schedule);

  opts.onEvent?.(`Watching ${rootPath} (debounce ${debounceMs}ms)`);
  await runIndex();

  return async () => {
    await watcher.close();
    if (timer) clearTimeout(timer);
    await svc.close();
  };
}
