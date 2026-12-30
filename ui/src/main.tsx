import React from "react";
import ReactDOM from "react-dom/client";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { App } from "./App";
import "@fontsource-variable/sofia-sans";
import "@fontsource-variable/sofia-sans-semi-condensed";
import "./tokens.css";
import "./styles.css";

// Safari pinches the whole page in spite of touch-action, and leaves it shifted after its keyboard is gone.
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("focusout", () => setTimeout(() => {
  if (!document.activeElement?.matches("input, textarea, select")) window.scrollTo(0, 0);
}, 50));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <App />
      </LazyMotion>
    </MotionConfig>
  </React.StrictMode>
);
