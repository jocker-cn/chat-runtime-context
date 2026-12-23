import type {DemoMessage} from "../demoMessage";

const chart = {
    title: "月度渠道订单量",
    type: "line",
    unit: "单",
    labels: Array.from({length: 12}, (_, i) => new Date(2000, i, 1).toLocaleString("zh-CN", {month: "short"})),
    series: [
        {name: "线上", data: [320, 285, 396, 442, 510, 718, 545, 569, 626, 685, 928, 856]},
        {name: "门店", data: [245, 258, 271, 315, 367, 413, 394, 421, 478, 540, 602, 668]},
    ],
};

/** Ordinary chat messages so the sample exercises the same Markdown, chart and Workbench adapters. */
export function chartExample(): DemoMessage[] {
    return [
        {id: "question", role: "user", content: "对比这一年线上和门店的订单量，哪个月的总量最高？"},
        {id: "answer", role: "assistant", content: [
            "**11 月**的订单最多，共 **1,530 单**。其中线上 928 单，门店 602 单。",
            "```chart\n" + JSON.stringify(chart) + "\n```",
            "点击图表右上角的「在工作台打开」，选择月份后点「加入输入框」，就能把当月数据写进草稿。",
        ].join("\n\n")},
    ];
}
