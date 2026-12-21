const paths = {
  chat: "M4.2 16.4a9 9 0 1 1 3.5 3.4L3 21l1.2-4.6Z M12 8.5v7 M8.5 12h7",
  document: "M6 3.5h8l4.5 4.6v12.4H6z M14 3.5V9h4.5 M9 12h6m-6 4h4",
  folder: "M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 9h18",
  chart: "M4 4v16h16 M7 15l4-5 4 2 5-7 M16 5h4v4",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M3 12h18 M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z",
  list: "M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11",
  grid: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z",
  activity: "M2 12h5l3-8 4 16 3-8h5",
  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M16 16l5 5",
  plus: "M12 4v16M4 12h16",
  close: "M6 6l12 12M18 6 6 18",
  panel: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M15 4v16",
  expand: "M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4",
  shrink: "M4 8h4V4m8 0v4h4M4 16h4v4m8 0v-4h4",
  back: "M11 5l-7 7 7 7M5 12h15",
  open: "M6 18 18 6 M8 6h10v10",
  next: "M9 6l6 6-6 6",
};

export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}
