import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--color-background)", ink: "var(--color-text)",
        primary: "var(--color-primary)", selected: "var(--color-selected)",
      },
      maxWidth: { column: "var(--column-width)", report: "var(--report-width)" },
      minHeight: { touch: "var(--touch-height)" },
    },
  },
} satisfies Config;
