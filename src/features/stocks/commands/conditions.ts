export interface Condition {
  label: string;
  text: string;
}

export interface Indicator {
  name: string;
  options: Condition[];
  exclusive?: boolean;
}

function choices(name: string, values: string[], phrase = (value: string) => value): Indicator {
  return { name, options: values.map((label) => ({ label, text: phrase(label) })) };
}

function signal(name: string, ...values: string[]) {
  return choices(name, values, (value) => name + value);
}

/** A short range in the menu becomes an unambiguous natural-language clause in the prompt. */
function bands(name: string, limits: (number | string)[], unit = "", edges: "all" | "positive" | "closed" = "all"): Indicator {
  const values = limits.map((limit) => limit === 0 ? "0" : limit + unit);
  const first = values[0]!, last = values.at(-1)!;
  const options: Condition[] = [];
  if (edges === "all") { options.push({ label: `小于${first}`, text: `${name}小于${first}` }); }
  values.slice(1).forEach((high, index) => {
    const low = values[index];
    options.push({ label: `${low}~${high}`, text: `${name}大于等于${low}小于等于${high}` });
  });
  if (edges !== "closed") { options.push({ label: `大于${last}`, text: `${name}大于${last}` }); }
  return { name, exclusive: true, options };
}

function withOption(indicator: Indicator, text: string): Indicator {
  return { ...indicator, options: [...indicator.options, { label: text, text }] };
}

function period(name: string, metric: string) {
  return choices(name, ["10日", "20日", "60日", "120日"], (days) => `最近${days}${metric}`);
}

export const groups: { name: string; indicators: Indicator[] }[] = [
  {
    name: "技术面",
    indicators: [
      choices("均线", ["多头排列", "均线粘合", "股价站上5日线", "5日线金叉10日线"]),
      choices("资金流入", ["资金流入", "1000万以上", "5000万以上", "1亿以上"],
        (value) => value === "资金流入" ? value : `资金流入${value}`),
      signal("MACD", "金叉", "零轴金叉", "买入信号", "底背离"),
      signal("KDJ", "金叉", "买入信号", "底背离", "拐头向上"),
      signal("RSI", "金叉", "买入信号", "超卖", "底背离"),
      signal("BOLL", "突破下轨", "突破中轨", "突破上轨", "开口张开"),
      signal("CCI", "买入信号", "超卖", "底背离", "拐头向上"),
      signal("BIAS", "金叉", "买入信号", "超卖", "底背离"),
      choices("形态", [
        "放量", "上升通道", "金针探底", "出水芙蓉", "缩量", "空中加油", "箱体突破", "一阳三线", "老鸭头",
        "上涨两颗星", "乌云盖顶", "夺命长阳", "长阳重炮", "五子送财", "两黑夹一红", "一阳包四阴", "一阳四线",
        "一阳五线", "巨量长阳", "蜻蜓点水", "多方炮", "涨停回马枪", "尖三兵", "仙人指路", "红三兵", "阳包阴",
        "阴包阳", "放量突破", "早晨十字星", "四阳夹一阴", "穿头破脚", "阳十字星", "阴十字星", "身怀六甲",
        "曙光初现", "长下影线", "假阴线",
      ]),
      signal("WR", "买入信号", "金叉"),
      signal("MTM", "金叉", "买入信号", "二次金叉"),
    ],
  },
  {
    name: "行情面",
    indicators: [
      bands("量比", [1, 3, 5]), bands("涨跌幅", [-5, 0, 5], "%"),
      bands("DDE大单净量", [-1, 0, 1], "%"), bands("DDE大单净额", [0, 100, 1000], "万"),
      bands("委比", [0, 30, 50], "%"), bands("振幅", [1, 5, 10], "%"),
      bands("换手率", [1, 3, 5], "%"), bands("成交量", [100, 300, 500], "万"),
      bands("成交额", [500, 1000, 5000], "万"), bands("股价", [5, 10, 30], "元"),
      choices("分时指标", [
        "60分钟MACD金叉", "60分钟MACD底背离", "60分钟RSI超卖", "60分钟RSI超买", "60分钟CCI买入信号",
        "60分钟KDJ金叉", "30分钟MACD底背离", "15分钟涨速", "5分钟涨速", "当日振幅前100",
      ]),
      choices("强势股", ["连续上涨天数大于3", "5日涨幅大于20%"]),
      choices("涨停股", ["开盘涨停", "近一周有2次以上涨停", "连续涨停次数"]),
    ],
  },
  {
    name: "基本面",
    indicators: [
      bands("总股本", [2, 5, 10], "亿"), bands("流通股本", [2, 5, 10], "亿"),
      bands("总市值", [20, 50, 100], "亿"), bands("流通市值", [20, 50, 100], "亿"),
      withOption(bands("流通比例", [20, 50], "%"), "全流通"), bands("十大股东持股比例", [20, 50, 80], "%"),
      bands("股东户数", ["5千", "1万", "5万"]), bands("户均持股数", ["5千", "1万", "5万"]),
      choices("增减持", ["大股东增持", "大股东减持", "高管增持", "高管减持"]),
      choices("机构持股", ["基金持股", "券商持股", "社保持股", "信托持股", "保险持股", "QFII持股"]),
      choices("分红", ["10转1以上", "10送1以上", "10派1以上"]),
      choices("上市天数", ["小于30天", "小于100天", "小于1年", "大于1年"], (value) => `上市时间${value}`),
    ],
  },
  {
    name: "财务面",
    indicators: [
      bands("销售毛利率", [20, 50, 70], "%"), bands("市盈率", [0, 25, 50]),
      bands("市净率", [0, 1, 2, 5], "", "positive"), bands("市销率", [0, 1, 2, 5], "", "positive"),
      bands("净利润增长率", [0, 100, 500], "%"), bands("营业收入增长率", [0, 100, 500], "%"),
      bands("每股收益", [0, 0.5, 1], "元"), bands("每股收益增长率", [0, 100, 500], "%"),
      bands("净利润", [0, 1, 10], "亿"), withOption(bands("每股净资产", [3, 5]), "破净股"),
      bands("每股现金流", [0, 0.3, 0.5], "元"), bands("每股未分配利润", [0, 1, 3], "元"),
      bands("每股资本公积", [1, 2, 5], "元"), bands("净资产收益率", [0, 5, 15], "%"),
      bands("每股股利", [0.2, 0.5], "元"), choices("资产负债率", ["资产负债率小于20%", "资产负债率最小排名前10"]),
    ],
  },
  {
    name: "阶段表现",
    indicators: [
      choices("创阶段新高", ["历史", "20日", "60日", "120日"], (days) => `股价创${days}新高`),
      choices("创阶段新低", ["历史", "20日", "60日", "120日"], (days) => `股价创${days}新低`),
      period("阶段放量", "放量"), period("阶段缩量", "缩量"),
      signal("平台整理", "10日", "20日", "60日", "120日"),
      choices("平台突破", ["10日", "20日", "60日", "120日"], (days) => `突破平台${days}`),
      period("阶段涨幅", "涨幅"), period("阶段换手", "换手率"), period("阶段振幅", "振幅"),
    ],
  },
  {
    name: "特色数据",
    indicators: [
      choices("机构净额", [">0", ">1000万"], (value) => `机构净额大于${value.slice(1)}`),
      bands("龙虎榜机构买入占比", [0, 10, 20, 30], "%", "closed"),
      signal("机构评级", "买入", "推荐", "增持"),
      choices("关注度", ["问财关注度", "雪球关注度"]),
      choices("涨停", ["涨停", "首次涨停时间", "涨停原因", "涨停封单量", "涨停封单额"]),
    ],
  },
];

function exclusiveIndex(indicator: Indicator, parts: string[]) {
  if (!indicator.exclusive) { return -1; }
  return parts.findIndex((part) => indicator.options.some((option) => option.text === part.trim()));
}

/** The editable preview is the source of truth. Never regenerate or discard the user's own wording. */
export function toggleCondition(preview: string, indicator: Indicator, text: string) {
  const parts = preview.split(/([，,；;\n])/);
  const match = parts.findIndex((part) => part.trim() === text);
  if (match !== -1) {
    parts.splice(Math.max(0, match - 1), 2);
    return parts.join("").trim();
  }
  const index = exclusiveIndex(indicator, parts);
  if (index !== -1) {
    parts[index] = text;
    return parts.join("");
  }
  const join = !preview.trim() || /[，,；;\n]\s*$/.test(preview) ? "" : "，";
  return preview + join + text;
}
