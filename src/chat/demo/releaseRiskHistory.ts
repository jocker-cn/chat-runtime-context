import type { DemoMessage } from "./demoMessage";
import { createSourceAMockHistory } from "./demoRuntime";

export function createReleaseRiskHistory(): { agentA: DemoMessage[]; agentB?: DemoMessage[] } {
  const agentA = createSourceAMockHistory();
  agentA[0]!.clientTurnId = "turn-1";
  const file = {
    name: "发布检查单.txt",
    content: "发布 ID 2131\n\n[ ] 验证回滚脚本并记录演练结果\n[ ] 确认灰度错误率和延迟阈值\n[ ] 通知值班同事和客服负责人",
  };
  agentA[1]!.content += "\n\n```file\n" + JSON.stringify(file) + "\n```";
  agentA[2]!.clientTurnId = "turn-2";
  return {
    agentA,
    agentB: [
      { ...agentA[0]!, id: "history-b-1:user" },
      {
        id: "history-b-1:assistant",
        role: "assistant",
        content: "发布 2131 最大的风险是灰度异常后无法及时止损。建议先确认能否回退到上一版本，再约定谁监控错误率和延迟、谁有权暂停发布。",
      },
      { ...agentA[2]!, id: "history-b-2:user" },
      {
        id: "history-b-2:assistant",
        role: "assistant",
        content: "我建议把今晚的发布分成三个检查点。\n\n1. **发布前**，验证回滚脚本，确认值班人在线。\n2. **小流量灰度**，对比新旧版本的错误率和延迟。超过约定阈值就暂停扩量。\n3. **全量前**，由值班人确认监控稳定，再通知客服和业务方。",
      },
    ],
  };
}
