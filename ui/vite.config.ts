import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // The same variable moves the program itself, so the UI can be worked on against a second copy.
      // Host stays as the browser sent it: the program turns away requests whose Origin is another site.
      "/api": { target: `http://127.0.0.1:${process.env.GRIDSTUDIO_PORT ?? 8790}`, changeOrigin: false },
    },
  },
});
