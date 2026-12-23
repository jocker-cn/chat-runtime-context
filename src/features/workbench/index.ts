export { WorkbenchSplit, type WorkbenchSplitHandle, type WorkbenchSplitProps } from "./WorkbenchSplit";
export { ResourceVersions, targetKey } from "./ResourceVersions";
export { useWorkbenchLifetime, type WorkbenchSetup } from "./useWorkbenchLifetime";
export { Icon as WorkbenchIconView } from "./Icon";
export { WorkbenchStore, type WorkbenchTab } from "./WorkbenchStore";
export { Workbench, type WorkbenchProps, type WorkbenchSlots } from "./Workbench";
export { registerLocalFiles } from "./files";
export { registerWebPages } from "./web";
export type {
  ActionContext, OpenOptions, ResourceAction, ResourceProvider, ResourceView, WorkbenchAction, WorkbenchEntry, WorkbenchResource,
  ResourceExecution, WorkerExecution, WorkerRequest, WorkerReply,
  WorkbenchIcon, WorkbenchSelection, WorkbenchTarget, WorkbenchView, WorkbenchViewProps,
} from "./contract";
