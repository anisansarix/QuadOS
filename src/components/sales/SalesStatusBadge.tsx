import { Badge } from "@/components/ui/badge";

export function SalesStatusBadge({ status }: { status: string }) {
  const variant =
    status === "POSTED" ||
    status === "PAID" ||
    status === "ACCEPTED" ||
    status === "CONFIRMED" ||
    status === "CONVERTED" ||
    status === "INVOICED"
      ? "success"
      : status === "REJECTED" || status === "CANCELLED" || status === "EXPIRED"
        ? "destructive"
        : status === "PARTIALLY_PAID" || status === "SENT"
          ? "warning"
          : "outline";

  return <Badge variant={variant}>{status.replaceAll("_", " ")}</Badge>;
}
