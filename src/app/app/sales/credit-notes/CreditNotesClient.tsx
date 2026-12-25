"use client";

import Link from "next/link";
import { useMemo } from "react";

import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatInrNumber } from "@/lib/money";

interface CreditNoteRow {
  id: string;
  creditNoteNumber: string | null;
  creditNoteDate: string;
  customerId: string;
  salesInvoiceId: string;
  reason: string;
  restockItems: boolean;
  grandTotal: string;
  status: string;
}

export function CreditNotesClient({
  creditNotes,
  parties,
}: {
  creditNotes: CreditNoteRow[];
  parties: Array<{ id: string; name: string }>;
}) {
  const partyMap = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Credit Note Register</CardTitle>
        <CardDescription>
          Issue new Credit Notes directly from a posted{" "}
          <Link href="/app/sales/invoices" className="underline">
            Tax Invoice
          </Link>{" "}
          detail page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {creditNotes.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
            No credit notes issued yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Credit Note #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Restock</TableHead>
                  <TableHead className="text-right">Grand Total</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {creditNotes.map((cn) => (
                  <TableRow key={cn.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/app/sales/credit-notes/${cn.id}`}
                        className="text-[var(--q-ink)] hover:underline"
                      >
                        {cn.creditNoteNumber ?? "DRAFT"}
                      </Link>
                    </TableCell>
                    <TableCell>{cn.creditNoteDate}</TableCell>
                    <TableCell>{partyMap.get(cn.customerId) ?? "Customer"}</TableCell>
                    <TableCell className="max-w-xs truncate text-sm text-[var(--q-ink-muted)]">
                      {cn.reason}
                    </TableCell>
                    <TableCell>
                      <Badge variant={cn.restockItems ? "success" : "outline"}>
                        {cn.restockItems ? "Restock" : "Adjustment"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(cn.grandTotal)}
                    </TableCell>
                    <TableCell>
                      <SalesStatusBadge status={cn.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
