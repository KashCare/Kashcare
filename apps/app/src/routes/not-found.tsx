import { Link } from "react-router";

import { Card } from "@/components/ui/card";

export function NotFoundPage() {
  return (
    <Card>
      <title>Page not found | KashCare</title>
      <h1 className="text-[26px] font-semibold text-foreground">Page not found</h1>
      <p className="mt-1.5 text-[15px] text-foreground-2">
        That page doesn&apos;t exist.{" "}
        <Link to="/" className="font-semibold text-primary underline-offset-4 hover:underline">
          Go to your practices
        </Link>
      </p>
    </Card>
  );
}
