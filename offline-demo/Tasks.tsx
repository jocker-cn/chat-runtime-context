import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { cadence, parseTask, stamp, type Status, type Task, type TaskBook } from "./schedule";
import styles from "./Tasks.module.css";

const tabs = { active: "已开启 Active", paused: "已暂停 Paused", completed: "已完成 Done" } as const;
const examples = ["每天早上 9 点汇总渠道订单", "每周五 16:00 整理客服工单", "10 秒后提醒我检查基金走势"];

function Calendar() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4"/>
  </svg>;
}

type OpenTask = (item: Task) => void;
type OpenSession = (item: Task) => Promise<void>;

function TaskRow({ item, book, open }: { item: Task; book: TaskBook; open: OpenTask }) {
  const active = item.status === "active";
  return <li>
    <div className={styles.row}>
      <button type="button" className={styles.open} onClick={() => open(item)} aria-label={`打开聊天：${item.title}`}>
        <span className={styles.icon}><Calendar/></span>
        <span className={styles.copy}>
          <strong>{item.title}</strong>
          <small>{cadence(item)}{active && !item.once && ` · 下次 ${stamp(item.next)}`}</small>
        </span>
        <span className={styles.link}>打开聊天 ›</span>
      </button>
      <div className={styles.actions}>
        {active && <button onClick={() => book.change(item.id, "run")}>立即运行</button>}
        {item.status !== "completed" && <button onClick={() => book.change(item.id, active ? "pause" : "resume")}>
          {active ? "暂停" : "恢复"}</button>}
        <button aria-label={`删除 ${item.title}`} title="删除" onClick={() => {
          if (window.confirm("删除这条定时任务？")) { book.change(item.id, "delete"); }
        }}>×</button>
      </div>
    </div>
    {item.last && <p role="status">模拟结果 · {stamp(item.last)}<br/>{item.result}</p>}
  </li>;
}

function TaskList({ book, close, openTask }: { book: TaskBook; close(): void; openTask: OpenSession }) {
  const opening = useRef(false);
  const [failure, setFailure] = useState("");
  async function open(task: Task) {
    if (opening.current) { return; }
    opening.current = true;
    try {
      await openTask(task);
      close();
    } catch {
      setFailure("无法打开任务对话，请重试。");
    } finally { opening.current = false; }
  }

  const items = useSyncExternalStore(book.subscribe, book.snapshot);
  const [tab, select] = useState<Status>("active");
  const [query, search] = useState("");
  const [input, setInput] = useState<string>();
  const [error, setError] = useState("");
  const filtered = items.filter(t => t.status === tab && t.title.toLowerCase().includes(query.trim().toLowerCase()));

  function create(event: FormEvent) {
    event.preventDefault();
    const plan = parseTask(input ?? "", Date.now());
    if (!plan) { setError("请填写任务内容和有效时间。"); return; }
    book.add(plan);
    setInput(undefined); setError(""); search(""); select("active");
  }

  return <>
    <header>
      <h2 id="tasks-title">定时任务{import.meta.env.MODE !== "english" && <span> Scheduled tasks</span>}</h2>
      <button aria-label="新建任务" title="新建任务" onClick={() => { setInput(""); setError(""); }}>+</button>
      <button aria-label="关闭定时任务" onClick={close}>×</button>
    </header>
    {input !== undefined && <form onSubmit={create}>
      <input autoFocus aria-label="任务内容和时间" value={input} onChange={e => setInput(e.target.value)}
        placeholder={examples[0]}/>
      <button type="button" onClick={() => setInput(undefined)}>取消</button>
      <button className={styles.primary} type="submit">创建</button>
      {error && <small role="alert">{error}</small>}
    </form>}
    <div className={styles.filters}>
      {(Object.keys(tabs) as Status[]).map(key => <button key={key} aria-pressed={key === tab}
        onClick={() => select(key)}>{tabs[key]}</button>)}
    </div>
    <input className={styles.search} type="search" aria-label="搜索任务" placeholder="搜索任务" value={query}
      onChange={e => search(e.target.value)}/>
    {failure && <p role="alert">{failure}</p>}
    <ul>{filtered.map(item => <TaskRow key={item.id} item={item} book={book} open={open}/>)}</ul>
    {!filtered.length && <p className={styles.empty}>{query ? "没有匹配的任务" : "暂无任务"}</p>}
    {tab === "active" && !query && <section>
      <h3>推荐{import.meta.env.MODE !== "english" && <span> Suggestions</span>}</h3>
      {examples.map(text => <button key={text} onClick={() => { setInput(text); setError(""); }}>{text}<span>＋</span></button>)}
    </section>}
    <footer>在聊天中选择 <b>@schedule</b> 并描述任务即可创建。按本地时间模拟运行，刷新后重置。</footer>
  </>;
}

export function ScheduleButton({ book, collapsed, openTask }: { book: TaskBook; collapsed: boolean; openTask: OpenSession }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => book.tick(), 1000);
    return () => clearInterval(timer);
  }, [book]);
  return <>
    <button type="button" title="定时任务" aria-label="定时任务 Tasks" onClick={() => {
      setOpen(true); dialog.current?.showModal();
    }}><Calendar/>{!collapsed && "定时任务 Tasks"}</button>
    {createPortal(<dialog className={styles.dialog} ref={dialog} aria-labelledby="tasks-title"
      onClose={() => setOpen(false)}>
      {open && <TaskList book={book} openTask={openTask} close={() => dialog.current?.close()}/>}
    </dialog>, document.body)}
  </>;
}
