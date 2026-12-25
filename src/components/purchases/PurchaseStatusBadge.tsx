import { Badge } from "@/components/ui/badge";

export function PurchaseStatusBadge({ status }: { status: string }) {
  const variant =
    status === "POSTED" || status === "PAID" || status === "CONFIRMED" || status === "BILLED"
      ? "success"
      : status === "CANCELLED" || status === "VOIDED"
        ? "destructive"
        : status === "PARTIALLY_PAID"
          ? "warning"
          : "outline";

  return (
    <Badge variant={variant} className="min-w-[82px] justify-center uppercase">
      {status.replaceAll("_", " ")}
    </Badge>
  );
}
