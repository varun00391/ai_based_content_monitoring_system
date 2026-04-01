/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["DM Sans", "system-ui", "sans-serif"],
        display: ["Outfit", "system-ui", "sans-serif"],
      },
      colors: {
        ink: {
          950: "#07090f",
          900: "#0c1019",
          800: "#121826",
          700: "#1a2235",
        },
        accent: {
          DEFAULT: "#3b82f6",
          glow: "#60a5fa",
        },
        danger: "#f87171",
        warn: "#fbbf24",
      },
      backgroundImage: {
        "grid-fade":
          "linear-gradient(to bottom, transparent, #07090f), radial-gradient(ellipse 80% 50% at 50% -20%, rgba(59, 130, 246, 0.25), transparent)",
      },
    },
  },
  plugins: [],
};
