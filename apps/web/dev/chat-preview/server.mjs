import { fileURLToPath } from "node:url";

if (process.env.NODE_ENV === "production") throw new Error("Chat preview is development only");
process.env.NODE_ENV = "development";
const { createServer, transformWithOxc } = await import("vite");
const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL("./", import.meta.url)),
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react/jsx-runtime"] },
  plugins: [{
    name: "chat-preview-jsx",
    enforce: "pre",
    transform(code, id) {
      if (!/\.(js|jsx)$/.test(id)) return null;
      return transformWithOxc(code, id, { lang: "jsx", jsx: { runtime: "automatic" } });
    },
  }],
  server: { host: "127.0.0.1", port: 4178, strictPort: true },
});
await server.listen();
server.printUrls();
