import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@/styles/app.css";

import { App } from "@/app";
import { supabaseAuthAdapter } from "@/auth/supabase-adapter";
import { readEnv } from "@/lib/env";
import { NotConfiguredPage } from "@/routes/not-configured";

const config = readEnv(import.meta.env);
const root = createRoot(document.getElementById("root")!);

root.render(
  <StrictMode>
    {config.ok ? (
      <App auth={supabaseAuthAdapter(config.env.supabaseUrl, config.env.supabaseKey)} apiUrl={config.env.apiUrl} />
    ) : (
      <NotConfiguredPage problems={config.problems} />
    )}
  </StrictMode>
);
