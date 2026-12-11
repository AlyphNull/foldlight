import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Foldlight } from "./components/foldlight.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Foldlight />
  </StrictMode>,
);
