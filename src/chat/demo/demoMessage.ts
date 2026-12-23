import type { Message } from "@ag-ui/client";
import type { CommandDraft } from "../../features/plugin-command";

export interface DemoMessageAction {
  id: string;
  label: string;
  result: string;
}

export type DemoMessage = Message & {
  actions?: readonly DemoMessageAction[];
  clientTurnId?: string;
  referencedMessageId?: string;
  commandDraft?: CommandDraft;
  status?: string;
};

export function getDemoMessageText({ content }: Message) {
  if (typeof content === "string") { return content; }
  if (!Array.isArray(content)) { return ""; }
  return content.map((part) => part.type === "text" ? part.text : `[${part.type}]`).join("\n");
}

export type DemoAiErrorMessage = DemoMessage & {
  role: "activity";
  activityType: string;
};

export function isDemoAiErrorMessage(
  message: DemoMessage,
): message is DemoAiErrorMessage {
  return (
    message.role === "activity" &&
    message.activityType?.trim()?.toLowerCase() === "error"
  );
}
