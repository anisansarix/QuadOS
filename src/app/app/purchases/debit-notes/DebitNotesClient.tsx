"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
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

interface DebitNoteRow {
  id: string;
  debitNoteNumber: string | null;
  debitNoteDate: string;
  vendorId: string;
  purchaseBillId: string;
  reason: string;
  returnStockItems: boolean;
  grandTotal: string;
  status: string;
}

export function DebitNotesClient({
  debitNotes,
  bills,
  parties,
}: {
  debitNotes: DebitNoteRow[];
  bills: Array<{ id: string; billNumber: string | null }>;
  parties: Array<{ id: string; name: string }>;
}) {
  const partyMap = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);
  const billMap = useMemo(() => new Map(bills.map((b) => [b.id, b.billNumber])), [bills]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Debit Note Register</CardTitle>
        <CardDescription>
          Issue new Debit Notes directly from a posted{" "}
          <Link href="/app/purchases/bills" className="underline">
            Purchase Bill
          </Link>{" "}
          detail page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {debitNotes.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
            No debit notes issued yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Debit Note #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Linked Bill</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Return Stock</TableHead>
                  <TableHead className="text-right">Grand Total</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {debitNotes.map((dn) => (
                  <TableRow key={dn.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/app/purchases/debit-notes/${dn.id}`}
                        className="text-[var(--q-ink)] hover:underline"
                      >
                        {dn.debitNoteNumber ?? "DRAFT"}
                      </Link>
                    </TableCell>
                    <TableCell>{dn.debitNoteDate}</TableCell>
                    <TableCell>
                      <Link
                        href={`/app/purchases/bills/${dn.purchaseBillId}`}
                        className="text-xs underline"
                      >
                        {billMap.get(dn.purchaseBillId) ?? "Purchase Bill"}
                      </Link>
                    </TableCell>
                    <TableCell>{partyMap.get(dn.vendorId) ?? "Vendor"}</TableCell>
                    <TableCell className="max-w-xs truncate text-sm text-[var(--q-ink-muted)]">
                      {dn.reason}
                    </TableCell>
                    <TableCell>
                      <Badge variant={dn.returnStockItems ? "success" : "outline"}>
                        {dn.returnStockItems ? "Return Stock" : "Adjustment"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(dn.grandTotal)}
                    </TableCell>
                    <TableCell>
                      <PurchaseStatusBadge status={dn.status} />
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
