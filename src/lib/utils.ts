import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// tailwind-merge must know the app's own type scale (index.css @theme --text-*). Unknown
// text-* names are taken for colours, so "text-label text-muted-foreground" would lose the size.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["caption", "label", "body", "lead", "title", "heading", "display", "figure"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
