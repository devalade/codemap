export {
  codemapHome,
  daemonLogFile,
  daemonMetaFile,
  daemonPidFile,
  daemonSocketFile,
  workspacesRegistryFile,
} from "./paths.js";
export { formatResponse, parseLine, type JsonRpcRequest, type JsonRpcResponse } from "./protocol.js";
export {
  daemonCall,
  daemonEnabled,
  isDaemonReachable,
  socketPath,
} from "./client.js";
export {
  ensureDaemonWorkspace,
  fetchDaemonWorkspaceStatus,
  type DaemonWorkspaceStatus,
  type EnsureDaemonResult,
} from "./workspace.js";
export {
  triggerWorkspaceIndex,
  type RefreshIndexOptions,
  type RefreshIndexResult,
} from "./refresh.js";
