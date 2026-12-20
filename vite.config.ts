import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

const serverPort = Number(process.env.PORT ?? 4780);

export default defineConfig({
  root: "src/web",
  plugins: [preact()],
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
  // The dev server stays on this Mac: its proxy reaches the API from loopback,
  // so exposing it on the network would skip phone pairing.
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": `http://127.0.0.1:${serverPort}`,
    },
  },
});
