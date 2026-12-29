import { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  toggleTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window !== "undefined") {
      try {
        // dark unless the user picked light
        return localStorage.getItem("unl-theme") === "light" ? "light" : "dark";
      } catch {
        return "dark";
      }
    }
    return "dark";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    // phone status bar / browser bar follows the page top (index.css --background)
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0E0B08" : "#FAF7F2");
    try {
      localStorage.setItem("unl-theme", theme);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "light" ? "dark" : "light"));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
