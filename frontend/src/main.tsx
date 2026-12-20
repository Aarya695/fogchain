import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { OperatorGate } from "./OperatorGate";
import "./dispatch.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("FogChain root element was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <OperatorGate />
  </StrictMode>,
);
