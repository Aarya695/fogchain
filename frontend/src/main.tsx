import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./style.css";
import "./operations.css";
import "./workspace.css";
import "./winter.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("FogChain root element was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
