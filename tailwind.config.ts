import type { Config } from "tailwindcss";
const v = (n: string) => `rgb(var(--${n}) / <alpha-value>)`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"), card: v("card"), ink: v("ink"), muted: v("muted"), line: v("line"),
        bay: v("bay"), gorse: v("gorse"), rust: v("rust"), moss: v("moss"),
      },
      fontFamily: {
        sans: ['"SF Pro Text"', "-apple-system", "system-ui", '"Segoe UI"', "Roboto", "sans-serif"],
        display: ['"SF Pro Display"', "-apple-system", "system-ui", '"Segoe UI"', "sans-serif"],
      },
      borderRadius: { photo: "14px" },
    },
  },
  plugins: [],
} satisfies Config;
