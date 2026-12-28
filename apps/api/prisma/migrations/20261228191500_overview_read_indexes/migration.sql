-- CreateIndex
CREATE INDEX "Meeting_status_meetingDate_idx" ON "Meeting"("status", "meetingDate");

-- CreateIndex
CREATE INDEX "DuesInvoice_status_paidAt_idx" ON "DuesInvoice"("status", "paidAt");
