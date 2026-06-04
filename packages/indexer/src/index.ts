export { WorkspaceService, type InitResult, type ScanOptions, type ScanResult } from "./workspace-service.js";
export { walkRepository, walkPaths, detectLanguage, type WalkedFile } from "./walker.js";
export { loadIgnoreRules } from "./ignore.js";
export { watchWorkspace, type WatchOptions } from "./watch.js";
export { runLanguageAnalysis, runTypeScriptAnalysis, type AnalyzeStats } from "./analyze-pipeline.js";
export { expandImpactClosure } from "./closure.js";
