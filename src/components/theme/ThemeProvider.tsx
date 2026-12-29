"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useServerInsertedHTML } from "next/navigation";
import { Monitor, Moon, Sun } from "@/components/icons";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "pryva-theme";

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  resolvedTheme: "light",
  setTheme: () => {},
});

export const themeScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}')||'light';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.setAttribute('data-theme',d?'dark':'light');if(d){r.classList.add('dark');r.classList.remove('light');}else{r.classList.add('light');r.classList.remove('dark');}}catch(e){}})();`;

export function ThemeScript() {
  const inserted = useRef(false);
  useServerInsertedHTML(() => {
    if (inserted.current) return null;
    inserted.current = true;
    return (
      <script
        id="pryva-theme-script"
        dangerouslySetInnerHTML={{ __html: themeScript }}
      />
    );
  });

  return null;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);

  // Initialize theme from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as Theme | null;
      if (saved === "light" || saved === "dark" || saved === "system") {
        setThemeState(saved);
      } else {
        setThemeState("light");
      }
    } catch {
      // Ignore localStorage access failures in restricted environments
    }
    setMounted(true);
  }, []);

  // Update DOM and listeners whenever theme changes
  useEffect(() => {
    function isDarkPreferred() {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return false;
      }
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }

    function apply() {
      const isDark =
        theme === "dark" || (theme === "system" && isDarkPreferred());
      const active: ResolvedTheme = isDark ? "dark" : "light";
      setResolvedTheme(active);

      const root = document.documentElement;
      root.setAttribute("data-theme", active);
      if (isDark) {
        root.classList.add("dark");
        root.classList.remove("light");
      } else {
        root.classList.add("light");
        root.classList.remove("dark");
      }

      // Sync cookie for SSR optimization
      try {
        document.cookie = `theme=${theme};path=/;max-age=31536000;SameSite=Lax`;
      } catch {
        // Ignore cookie write failures
      }
    }

    apply();

    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function onMediaChange() {
      if (theme === "system") {
        apply();
      }
    }

    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onMediaChange);
      return () => media.removeEventListener("change", onMediaChange);
    }
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  }, []);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme: mounted ? resolvedTheme : "light",
      setTheme,
    }),
    [theme, resolvedTheme, mounted, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

/**
 * Compact icon button to toggle theme quickly.
 */
export function QuickThemeToggle({ className = "" }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
      title={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
      className={`tap-row grid size-9.5 place-items-center rounded-xl border border-line bg-white/80 dark:bg-lav-50/40 text-ink-2 shadow-xs backdrop-blur-xs transition-colors hover:border-lav-300 hover:bg-lav-50 dark:hover:bg-lav-100/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-lav-600 ${className}`}
    >
      {resolvedTheme === "dark" ? (
        <Sun width={17} height={17} className="text-amber-400" />
      ) : (
        <Moon width={17} height={17} className="text-lav-700" />
      )}
    </button>
  );
}

/**
 * Full segmented theme picker for Settings page.
 */
export function ThemeSegmentedPicker() {
  const { theme, setTheme } = useTheme();

  const options = [
    {
      value: "light" as const,
      label: "Light",
      icon: Sun,
      description: "Clean, warm cream background",
    },
    {
      value: "dark" as const,
      label: "Dark",
      icon: Moon,
      description: "Deep violet-tinted dark surfaces",
    },
    {
      value: "system" as const,
      label: "Auto",
      icon: Monitor,
      description: "Syncs with your device preference",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Theme preference">
      {options.map((opt) => {
        const Icon = opt.icon;
        const selected = theme === opt.value;

        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(opt.value)}
            className={`group flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all ${
              selected
                ? "border-lav-500 bg-lav-50/70 shadow-xs ring-2 ring-lav-400/40"
                : "border-line bg-white hover:border-lav-300 hover:bg-lav-50/30"
            }`}
          >
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-xl border transition-colors ${
                selected
                  ? "border-lav-300 bg-lav-100 text-lav-800"
                  : "border-line bg-cream/50 text-ink-3 group-hover:text-ink"
              }`}
              aria-hidden="true"
            >
              <Icon width={18} height={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.875rem] font-bold text-ink">
                {opt.label}
              </p>
              <p className="mt-0.5 text-micro text-ink-3 leading-snug">
                {opt.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
