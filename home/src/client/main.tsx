import "@career/ui/styles.css";
import "./home.css";
import "@career/cv-letters/cv.css";
import "@career/evidence-bank/bank.css";
import "@career/gap-checker-app/gap.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CvApp } from "@career/cv-letters/client";
import { BankApp } from "@career/evidence-bank/client";
import { GapApp } from "@career/gap-checker-app/client";
import { App } from "./App.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");
createRoot(root).render(
  <StrictMode>
    {/^\/cv(\/|$)/.test(window.location.pathname) ? (
      <CvApp pathname={window.location.pathname} />
    ) : /^\/bank(\/|$)/.test(window.location.pathname) ? (
      <BankApp pathname={window.location.pathname} />
    ) : /^\/gap(\/|$)/.test(window.location.pathname) ? (
      <GapApp />
    ) : (
      <App />
    )}
  </StrictMode>,
);
