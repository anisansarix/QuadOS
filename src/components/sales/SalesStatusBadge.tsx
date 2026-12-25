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
      : status === "REJECTED" ||
          status === "CANCELLED" ||
          status === "EXPIRED" ||
          status === "VOIDED"
        ? "destructive"
        : status === "PARTIALLY_PAID" || status === "SENT"
          ? "warning"
          : "outline";

  return (
    <Badge variant={variant} className="min-w-[82px] justify-center uppercase">
      {status.replaceAll("_", " ")}
    </Badge>
  );
}
