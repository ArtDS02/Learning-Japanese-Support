import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import AccountButton from "./AccountButton";
import "../../styles/common/bubble-nav.css";

const COMPACT = "(max-width: 768px)";
const SCROLL_TO_CLOSE = 18;

const ICON_PATHS = {
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M18 6 6 18",
  today: "M12 22a7 7 0 0 0 7-7c0-4-3-7-4-8 0 3-2 4-3 4 0-4-2-7-4-9 1 4-1 5-3 9-3 5 1 11 7 11Z",
  course: "M7 7h10a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h10M7 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  learn: "M4 4h4v16H4zM8 4h4v16H8zM13 5l4-1 4 15-4 1z",
  practice: "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM18 12a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM14 12a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z",
  me: "M4 20v-5m5 5V9m6 11v-8m5 8V4",
  minna: "M12 7c-3-3-6-3-10-2v15c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 2Zm0 0v14",
  studyplan: "M3 7h18v14H3zM3 11h18M8 3v6m8-6v6M8 15h3m3 0h2",
  vocabulary: "M4 19V5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1 0-4h14M9 14l3-7 3 7m-5-2h4",
  grammar: "M8 5h12m-9 7h9m-6 7h6M3 5h2m1 7h2m1 7h2",
  numbers: "M4 9h16M3 15h16M10 3 7 21M17 3l-3 18",
  modifiers: "M3 4h8l10 10-7 7L3 10V4Zm4 3h.01",
  exercises: "M12 4H4v16h16v-8M9 15l1-4 8-8 3 3-8 8-4 1Z",
  listening: "M3 14v-2a9 9 0 0 1 18 0v2M3 13h4v7H3zM17 13h4v7h-4z",
  tips: "M9 18v-2a6 6 0 1 1 6 0v2H9Zm1 3h4",
  search: "M16 10a6 6 0 1 0-12 0 6 6 0 0 0 12 0Zm-1 5 5 5",
  account: "M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  admin: "m8 6-5 6 5 6m8-12 5 6-5 6m-3-14-2 16",
  chevron: "m15 6-6 6 6 6",
  back: "M20 12H4m6-6-6 6 6 6",
};

function NavIcon({ name, className = "" }) {
  if (name === "kana" || name === "kanji") {
    return <span className={`bubble-nav__glyph ${className}`} aria-hidden="true">{name === "kana" ? "あ" : "漢"}</span>;
  }

  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

export default function BubbleNav({ activeTab, groups, tabs, onSelect, onSearch }) {
  const [open, setOpen] = useState(false);
  const [groupId, setGroupId] = useState(null);
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT).matches);
  const navRef = useRef(null);
  const launcherRef = useRef(null);
  const focusTarget = useRef(null);
  const scrollStart = useRef(0);

  const close = useCallback((restoreFocus = true) => {
    if (restoreFocus) launcherRef.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);

  useEffect(() => {
    const query = window.matchMedia(COMPACT);
    const onChange = (event) => setCompact(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    if (!open || !focusTarget.current) return;
    navRef.current.querySelector(focusTarget.current)?.focus({ preventScroll: true });
    focusTarget.current = null;
  }, [open, groupId]);

  useEffect(() => {
    if (!open) return;

    const hasFocus = () => navRef.current.contains(document.activeElement);
    const onPointerDown = (event) => {
      if (!navRef.current.contains(event.target)) close(hasFocus());
    };
    const onScroll = () => {
      if (Math.abs(window.scrollY - scrollStart.current) >= SCROLL_TO_CLOSE) close(hasFocus());
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(hasFocus());
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        close(hasFocus());
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [close, open]);

  function toggle() {
    if (open) {
      close();
      return;
    }
    scrollStart.current = window.scrollY;
    focusTarget.current = ".bubble-nav__groups > button";
    setGroupId(null);
    setOpen(true);
  }

  function showGroup(id) {
    const nextGroup = groupId === id ? null : id;
    focusTarget.current = nextGroup ? `#bubble-group-${id} .bubble-nav__chip` : `#bubble-trigger-${id}`;
    setGroupId(nextGroup);
  }

  function select(id) {
    close();
    onSelect(id);
  }

  return (
    <>
      <div className="bubble-nav__wash" data-open={open} aria-hidden="true" />
      <nav className="bubble-nav" data-open={open} data-branch={Boolean(groupId)} aria-label="Khu vực học" ref={navRef}
        onBlur={(event) => {
          if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(false);
        }}>
        <button type="button" className="bubble-nav__launch" ref={launcherRef} onClick={toggle}
          aria-label={open ? "Đóng menu" : "Mở menu"} aria-expanded={open} aria-controls="bubble-nav-levels">
          <NavIcon name="menu" className="bubble-nav__open-icon" />
          <NavIcon name="close" className="bubble-nav__close-icon" />
        </button>

        <div className="bubble-nav__levels" id="bubble-nav-levels" inert={!open} aria-hidden={!open || undefined}>
          <div className="bubble-nav__groups" inert={compact && Boolean(groupId)} aria-hidden={compact && groupId ? true : undefined}>
            {groups.map((group, index) => {
              const single = group.tabs.length === 1;
              const current = group.tabs.includes(activeTab);
              return (
                <button key={group.id} type="button" className="bubble-nav__pill" style={{ "--index": index }}
                  id={`bubble-trigger-${group.id}`} data-current={current} aria-current={single && current ? "page" : undefined}
                  aria-expanded={single ? undefined : groupId === group.id}
                  aria-controls={single ? undefined : `bubble-group-${group.id}`}
                  onClick={() => single ? select(group.tabs[0]) : showGroup(group.id)}>
                  <NavIcon name={group.id} />
                  <span>{group.label}</span>
                  {!single && <NavIcon name="chevron" className="bubble-nav__chevron" />}
                </button>
              );
            })}
            <div className="bubble-nav__utilities" style={{ "--index": groups.length }}>
              <button type="button" className="bubble-nav__utility" title="Tìm kiếm (Ctrl/⌘ + K)"
                aria-label="Tìm kiếm toàn bộ nội dung" aria-keyshortcuts="Control+K Meta+K" onClick={() => { close(); onSearch(); }}>
                <NavIcon name="search" />
              </button>
              <AccountButton className="bubble-nav__utility" icon={<NavIcon name="account" />} onOpen={close} />
              {tabs.admin && (
                <button type="button" className="bubble-nav__utility" aria-label="Admin" title="Admin (chỉ bản dev)"
                  aria-current={activeTab === "admin" ? "page" : undefined} onClick={() => select("admin")}>
                  <NavIcon name="admin" />
                </button>
              )}
            </div>
          </div>

          {groups.map((group, index) => {
            if (group.tabs.length === 1) return null;
            const expanded = groupId === group.id;
            return (
              <div key={group.id} className="bubble-nav__branch" id={`bubble-group-${group.id}`}
                style={{ "--row": index }} data-expanded={expanded} inert={!expanded} aria-hidden={!expanded || undefined}>
                <div className="bubble-nav__branch-heading">
                  <button type="button" className="bubble-nav__back" onClick={() => showGroup(group.id)}>
                    <NavIcon name="back" /> Tất cả mục
                  </button>
                  <span>{group.label}</span>
                </div>
                <div className="bubble-nav__chips" style={{ "--last": group.tabs.length - 1 }}>
                  {group.tabs.map((id, chipIndex) => (
                    <button key={id} type="button" className="bubble-nav__pill bubble-nav__chip" style={{ "--index": chipIndex }}
                      onClick={() => select(id)} aria-current={activeTab === id ? "page" : undefined}>
                      <NavIcon name={id} />
                      <span>{tabs[id].label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </nav>
    </>
  );
}
