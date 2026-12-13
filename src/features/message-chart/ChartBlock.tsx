import { useEffect, useMemo, useRef, useState } from "react";
import { ChartPreview } from "./Chart";
import { inspectChart, MAX_CHART_TEXT, readChartSample, type ChartData, type ChartSample } from "./chartData";
import styles from "./Chart.module.css";

interface BlockProps {
  code: string;
  prepare(code: string, signal: AbortSignal): Promise<unknown>;
  onOpen(chart: ChartData, index?: number, sample?: ChartSample): void;
}

export function ChartBlock(props: BlockProps) {
  const parsed = useMemo(() => inspectChart(props.code), [props.code]);
  if (parsed === "worker") return <BackgroundPreview {...props}/>;
  if (parsed) return <ChartPreview chart={parsed} onOpen={(index) => props.onOpen(parsed, index)}/>;
  if (props.code.length > MAX_CHART_TEXT) return <p className={styles.pending}>图表内容过大，无法预览。</p>;
  return <pre><code className="language-chart">{props.code}</code></pre>;
}

function BackgroundPreview({ code, prepare, onOpen }: BlockProps) {
  const [result, setResult] = useState<{ code: string; sample?: ChartSample; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let done = false;
    let controller: AbortController | undefined;
    let observer: IntersectionObserver | undefined;
    const start = () => {
      if (done || controller) return;
      controller = new AbortController();
      const { signal } = controller;
      void prepare(code, signal).then((value) => {
        if (signal.aborted) return;
        const sample = readChartSample(value);
        done = true;
        observer?.disconnect();
        setResult({ code, sample });
      }).catch((reason: unknown) => {
        if (signal.aborted) return;
        done = true;
        observer?.disconnect();
        setResult({ code, error: reason instanceof Error ? reason.message : "无法生成图表预览。" });
      });
    };
    const stop = () => {
      controller?.abort();
      controller = undefined;
    };
    if (container.current && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(([entry]) => entry?.isIntersecting ? start() : stop(), { rootMargin: "240px" });
      observer.observe(container.current);
    } else start();
    return () => { done = true; observer?.disconnect(); stop(); };
  }, [code, prepare, attempt]);

  const current = result?.code === code ? result : undefined;
  if (current?.sample) {
    const { sample } = current;
    const large = sample.count > sample.chart.labels.length ? sample : undefined;
    return <ChartPreview chart={sample.chart} sample={large} onOpen={(i) => onOpen(sample.chart, i, large)}/>;
  }
  return <div ref={container} className={styles.pending} role="status">
    {current?.error ? <>
      {current.error}
      <button type="button" onClick={() => { setResult(undefined); setAttempt(attempt + 1); }}>重试</button>
    </> : "正在准备图表预览…"}
  </div>;
}
