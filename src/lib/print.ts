// Prints the current page on a white sheet: switches to the light theme for the print,
// then puts the user's theme back. The app's menus and bars carry print:hidden.
export function printPage() {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const restore = () => {
    if (wasDark) root.classList.add("dark");
    window.removeEventListener("afterprint", restore);
  };
  if (wasDark) root.classList.remove("dark");
  window.addEventListener("afterprint", restore);
  // let the light colours paint before the print dialog takes the snapshot
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
}
