import { Suspense } from "react";
import EmailBulkSenderWorkspace from "@/components/EmailBulkSenderWorkspace";

export default function EmailSenderPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl space-y-4">
          <div className="h-32 animate-pulse rounded-2xl bg-neutral-200 dark:bg-[#181818]" />
          <div className="h-96 animate-pulse rounded-2xl bg-neutral-200 dark:bg-[#181818]" />
        </div>
      }
    >
      <EmailBulkSenderWorkspace />
    </Suspense>
  );
}
