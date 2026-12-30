import { test, expect } from "@playwright/test";

// Smallest valid one-page PDF with correct xref offsets.
function makePdf(text: string): Buffer {
  const stream = `BT /F1 24 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

test("upload, preview and delete a PDF in the group Files tab", async ({
  page,
}) => {
  await page.goto("/courses");
  const href = await page
    .getByRole("link", { name: "Software Engineering Praktikum" })
    .getAttribute("href");
  const courseId = href!.match(/\/courses\/([^/?]+)/)![1];
  await page.goto(`/courses/${courseId}/groups`);
  await page.getByText("Team Alpha").click();
  await expect(page).toHaveURL(/\/groups\/[^/?]+/);
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(page).toHaveURL(/tab=files/);

  const filename = `e2e-report-${Date.now()}.pdf`;
  await page.getByTestId("group-file-input").setInputFiles({
    name: filename,
    mimeType: "application/pdf",
    buffer: makePdf("Imprint e2e"),
  });

  const row = page.getByRole("row", { name: new RegExp(filename) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Local Admin");

  await row.getByRole("button", { name: filename, exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const iframe = dialog.locator("iframe");
  await expect(iframe).toBeVisible();

  const src = await iframe.getAttribute("src");
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect(res.headers()["content-disposition"]).toMatch(/^inline/);
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await res.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await expect(
    dialog.getByRole("link", { name: "Open in new tab" })
  ).toHaveAttribute("href", src!);
  await dialog.getByRole("button", { name: "Close preview" }).click();

  await row.getByRole("button", { name: `Delete ${filename}` }).click();
  await expect(row).toHaveCount(0);
});
