import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import Preloader from "./components/common/Preloader";
import ErrorBoundary from "./components/common/ErrorBoundary";
import TabLoader from "./components/common/TabLoader";
import BubbleNav from "./components/common/BubbleNav";
import { startReminder } from "./lib/reminder";
import { applyFontScale, subscribeUserData } from "./lib/userdata";
import { writeRaw } from "./lib/storage";

// Áp cỡ chữ ngay khi nạp module (trước lần vẽ đầu) để không thấy chữ nhảy cỡ.
applyFontScale();

// Tìm kiếm toàn cục cũng lazy: chỉ mục của nó đọc mọi file data, để import tĩnh
// là kéo toàn bộ JSON vào bundle đầu tiên — đúng thứ vừa tách ra.
const GlobalSearch = lazy(() => import("./components/common/GlobalSearch"));

// Mỗi tab là một chunk riêng: mở app không phải tải toàn bộ ~830KB JSON của
// cả 11 tab nữa, chỉ tải phần đang xem.
const HomeTab = lazy(() => import("./components/HomeTab"));
const VocabularyTab = lazy(() => import("./components/VocabularyTab"));
const GrammarTab = lazy(() => import("./components/GrammarTab"));
const MinnaTab = lazy(() => import("./components/MinnaTab"));
const KanjiTab = lazy(() => import("./components/KanjiTab"));
const KanaTab = lazy(() => import("./components/KanaTab"));
const NumbersTab = lazy(() => import("./components/NumbersTab"));
const ModifiersTab = lazy(() => import("./components/ModifiersTab"));
const ListeningTab = lazy(() => import("./components/ListeningTab"));
const TipsTab = lazy(() => import("./components/TipsTab"));
const ExercisesTab = lazy(() => import("./components/ExercisesTab"));
const StudyPlanTab = lazy(() => import("./components/StudyPlanTab"));
const ProgressTab = lazy(() => import("./components/ProgressTab"));

// Admin chỉ có ở chế độ dev (npm run dev). Bản build production không kèm.
const IS_DEV = import.meta.env.DEV;
const AdminTab = IS_DEV ? lazy(() => import("./components/admin/AdminTab")) : null;

const TABS = [
  { id: "home",       label: "Học hôm nay" },
  { id: "minna",      label: "Minna no Nihongo 1" },
  { id: "studyplan",  label: "Lộ trình" },
  { id: "kana",       label: "Kana" },
  { id: "vocabulary", label: "Từ vựng" },
  { id: "kanji",      label: "Kanji" },
  { id: "grammar",    label: "Ngữ pháp" },
  { id: "numbers",    label: "Số đếm" },
  { id: "modifiers",  label: "Từ bổ nghĩa" },
  { id: "exercises",  label: "Bài tập" },
  { id: "listening",  label: "Nghe" },
  { id: "tips",       label: "Mẹo thi" },
  { id: "progress",   label: "Tiến độ" },
  ...(IS_DEV ? [{ id: "admin", label: "Admin" }] : []),
];

const GROUPS = [
  { id: "today",    label: "Hôm nay",   tabs: ["home"] },
  { id: "course",   label: "Theo bài",  tabs: ["minna", "studyplan"] },
  { id: "learn",    label: "Kiến thức", tabs: ["kana", "vocabulary", "kanji", "grammar", "numbers", "modifiers"] },
  { id: "practice", label: "Luyện thi", tabs: ["exercises", "listening", "tips"] },
  { id: "me",       label: "Tiến độ",   tabs: ["progress"] },
];

const TAB_BY_ID = Object.fromEntries(TABS.map((t) => [t.id, t]));
const VALID = new Set(TABS.map((t) => t.id));

// Preloader thương hiệu chỉ chạy MỘT LẦN mỗi phiên trình duyệt. App này để học
// hằng ngày, mở lại chục lần một buổi — lần nào cũng bắt ngồi xem 2,7 giây thì
// nó thành vật cản chứ không còn là ấn tượng. Đổi thành `false` nếu muốn chạy
// lại ở mọi lần tải trang.
const PRELOADER_ONCE_PER_SESSION = true;
const PRELOADER_KEY = "artds-preloader-seen";

function shouldPreload() {
  if (!PRELOADER_ONCE_PER_SESSION) return true;
  try {
    return !sessionStorage.getItem(PRELOADER_KEY);
  } catch {
    return true; // chế độ riêng tư chặn sessionStorage — cứ chạy như bình thường
  }
}

/**
 * Nút lên đầu trang. Tab Từ vựng/Kanji dài vài trăm thẻ, mà bộ lọc và ô tìm
 * kiếm đều nằm trên cùng — cuộn tay ngược lên mỗi lần đổi lọc rất mệt.
 */
function BackToTop() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 600);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!show) return null;

  return (
    <button
      className="to-top"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Lên đầu trang"
      title="Lên đầu trang"
    >
      ↑
    </button>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState(() => {
    let saved = null;
    try {
      saved = localStorage.getItem("jlpt-active-tab");
    } catch {
      /* chế độ riêng tư chặn localStorage */
    }
    return saved && VALID.has(saved) ? saved : "home";
  });
  const [mounted, setMounted] = useState(false);
  const [preloading, setPreloading] = useState(shouldPreload);
  const [revealing, setRevealing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Đích cụ thể trong tab, từ trang chủ hoặc tìm kiếm toàn cục.
  const [jump, setJump] = useState(null);

  // Trang chỉ hiện sau khi preloader xong. Nó chạy đè lên trên nên trong lúc đó
  // các tab vẫn tải bình thường ở dưới — hết preloader là nội dung đã sẵn sàng.
  useEffect(() => {
    if (preloading) return undefined;
    const t = setTimeout(() => setMounted(true), 50);
    return () => clearTimeout(t);
  }, [preloading]);

  const onPreloaded = useCallback(() => {
    try {
      sessionStorage.setItem(PRELOADER_KEY, "1");
    } catch {
      /* không lưu được thì phiên sau xem lại — không đáng để chặn app */
    }
    setPreloading(false);
    setRevealing(true);
  }, []);

  // Gỡ class khi hiệu ứng nâng nội dung chạy xong.
  useEffect(() => {
    if (!revealing) return undefined;
    const t = setTimeout(() => setRevealing(false), 950);
    return () => clearTimeout(t);
  }, [revealing]);

  useEffect(() => {
    writeRaw("jlpt-active-tab", activeTab);
  }, [activeTab]);

  // Nhắc học chạy ở cấp App để hoạt động dù đang mở tab nào.
  useEffect(() => startReminder(), []);

  // Cài đặt đổi (ô cỡ chữ ở trang chủ, tab trình duyệt khác, nhập sao lưu) → áp lại cỡ chữ.
  useEffect(() => subscribeUserData(() => applyFontScale()), []);

  // Ctrl/⌘ + K mở tìm kiếm toàn cục ở bất kỳ tab nào.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const goTo = useCallback((tab, target) => {
    if (!VALID.has(tab)) return;
    setJump((prev) => target ? { tab, ...target, n: (prev?.n || 0) + 1 } : null);
    setActiveTab(tab);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  }, []);

  const onJump = useCallback((row) => {
    goTo(row.tab, { q: row.title });
  }, [goTo]);

  const jumped = jump && jump.tab === activeTab;
  const initialSearch = jumped ? jump.q : undefined;

  const renderTab = () => {
    switch (activeTab) {
      case "home":       return <HomeTab onGoTo={goTo} />;
      case "vocabulary": return <VocabularyTab initialSearch={initialSearch} initialLessonId={jumped ? jump.lessonId : undefined} />;
      case "grammar":    return <GrammarTab initialSearch={initialSearch} />;
      case "minna":      return <MinnaTab />;
      case "kanji":      return <KanjiTab initialSearch={initialSearch} />;
      case "kana":       return <KanaTab />;
      case "numbers":    return <NumbersTab />;
      case "modifiers":  return <ModifiersTab initialSearch={initialSearch} />;
      case "listening":  return <ListeningTab onGoTo={goTo} />;
      case "tips":       return <TipsTab />;
      case "exercises":  return <ExercisesTab initialView={jumped ? jump.view : undefined} initialExamId={jumped ? jump.examId : undefined} />;
      case "studyplan":  return <StudyPlanTab onGoTo={goTo} />;
      case "progress":   return <ProgressTab onGoTo={goTo} />;
      case "admin":      return IS_DEV && AdminTab ? <AdminTab /> : null;
      default:           return null;
    }
  };

  return (
    <>
      {preloading && <Preloader onDone={onPreloaded} />}

      <div className={`app ${mounted ? "app--mounted" : ""} ${revealing ? "app--reveal" : ""}`}>
        <a className="skip-link" href="#tabpanel">Bỏ qua thanh điều hướng</a>

        <div className="bg-orbs">
          <div className="bg-orb bg-orb--1" />
          <div className="bg-orb bg-orb--2" />
          <div className="bg-orb bg-orb--3" />
        </div>

        <header className="header">
          <div className="header__inner">
            <button
              className="header__logo header__logo--btn"
              onClick={() => goTo("home")}
              title="Về trang Học hôm nay"
            >
              <span className="header__flag">🇯🇵</span>
              <div>
                <h1 className="header__title">JLPT N5</h1>
                <p className="header__subtitle">Tổng hợp kiến thức</p>
              </div>
            </button>
            <a href="https://portfolio-5728c.web.app/" className="header__badge">ArtDS02</a>
          </div>
        </header>

        <BubbleNav
          activeTab={activeTab}
          groups={GROUPS}
          tabs={TAB_BY_ID}
          onSelect={goTo}
          onSearch={() => setSearchOpen(true)}
        />

        <main
          className="main-content"
          id="tabpanel"
          aria-label={TAB_BY_ID[activeTab].label}
          tabIndex={-1}
        >
          <ErrorBoundary resetKey={activeTab}>
            <Suspense fallback={<TabLoader label={TAB_BY_ID[activeTab]?.label} />}>
              <div key={`${activeTab}:${jumped ? jump.n : 0}`}>{renderTab()}</div>
            </Suspense>
          </ErrorBoundary>
        </main>

        {searchOpen && (
          <ErrorBoundary>
            <Suspense fallback={null}>
              <GlobalSearch open onClose={() => setSearchOpen(false)} onJump={onJump} />
            </Suspense>
          </ErrorBoundary>
        )}

        <BackToTop />

        <footer className="footer">
          <p>🎌 がんばってください！ · Chúc bạn thi JLPT N5 thành công!</p>
          <p>Copyright by ARTDS02</p>
        </footer>
      </div>
    </>
  );
}
