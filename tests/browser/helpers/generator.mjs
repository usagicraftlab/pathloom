import { expect } from "@playwright/test";

export async function ensurePrintableGenerator(page) {
  if (!(await page.locator("#cadStatus").getByText("コンポーネントを追加").count())) {
    return;
  }
  for (const name of ["Rectangle", "Stack / loft"]) {
    const viewport = page.locator(".node-viewport");
    const bounds = await viewport.boundingBox();
    await page.mouse.dblclick(bounds.x + bounds.width - 12, bounds.y + bounds.height - 12);
    const search = page.getByRole("searchbox", { name: "Search components" });
    await search.fill(name);
    await search.press("Enter");
  }
  await expect(page.locator("#cadStatus")).toContainText("layers");
}
