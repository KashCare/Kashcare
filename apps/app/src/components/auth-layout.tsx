import type { ReactNode } from "react";

import { BrandMark, Credit } from "@/components/brand";
import { Card } from "@/components/ui/card";

/** The centred card used by sign-in, the code step and "not connected yet". */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[420px]">
        <BrandMark className="mb-6" />
        <Card className="p-7 sm:p-8">{children}</Card>
        <div className="mt-6 text-center">
          <Credit />
        </div>
      </div>
    </main>
  );
}
