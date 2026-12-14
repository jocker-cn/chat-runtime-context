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
  if (parsed === "worker") { return <BackgroundPreview {...props}/>; }
  if (parsed) { return <ChartPreview chart={parsed} onOpen={(index) => props.onOpen(parsed, index)}/>; }
  if (props.code.length > MAX_CHART_TEXT) { return <p className={styles.pending}>This chart is too large to preview.</p>; }
  return <pre><code className="language-chart">{props.code}</code></pre>;
}

interface PreviewResult {
  code: string;
  sample?: ChartSample;
  error?: string;
}

async function loadPreview(code: string, prepare: BlockProps["prepare"], signal: AbortSignal): Promise<PreviewResult> {
  try {
    const value = await prepare(code, signal);
    return signal.aborted ? { code } : { code, sample: readChartSample(value) };
  } catch (reason) {
    return { code, error: reason instanceof Error ? reason.message : "Could not generate the chart preview." };
  }
}

function watchPreview(element: HTMLElement | null, request: (signal: AbortSignal) => void) {
  let controller: AbortController | undefined;
  let closed = false;
  const stop = () => { controller?.abort(); controller = undefined; };
  const start = () => {
    if (closed || controller) { return; }
    controller = new AbortController();
    request(controller.signal);
  };
  const observer = element && typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver(([entry]) => entry?.isIntersecting ? start() : stop(), { rootMargin: "240px" }) : undefined;
  if (observer && element) { observer.observe(element); } else { start(); }
  return () => { closed = true; observer?.disconnect(); stop(); };
}

function usePreview(code: string, prepare: BlockProps["prepare"]) {
  const [result, setResult] = useState<PreviewResult>();
  const [attempt, setAttempt] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stop = watchPreview(container.current, async (signal) => {
      const next = await loadPreview(code, prepare, signal);
      if (signal.aborted) { return; }
      stop();
      setResult(next);
    });
    return stop;
  }, [code, prepare, attempt]);
  return { container, result, retry: () => { setResult(undefined); setAttempt(attempt + 1); } };
}

function BackgroundPreview({ code, prepare, onOpen }: BlockProps) {
  const { container, result, retry } = usePreview(code, prepare);
  const current = result?.code === code ? result : undefined;
  if (current?.sample) {
    const { sample } = current;
    const large = sample.count > sample.chart.labels.length ? sample : undefined;
    return <ChartPreview chart={sample.chart} sample={large} onOpen={(i) => onOpen(sample.chart, i, large)}/>;
  }
  return <div ref={container} className={styles.pending} role="status">
    {current?.error ? <>
      {current.error}
      <button type="button" onClick={retry}>重试</button>
    </> : "正在准备图表预览…"}
  </div>;
}
