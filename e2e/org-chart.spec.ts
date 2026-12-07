import { expect, test } from "@playwright/test";
import { signIn } from "./helpers.ts";

// People › Org chart (0.5, M28, m28-c): Fernwood's 14 people from who reports to whom, read only, the same for an
// admin and an employee; Leo and Aisha, whose manager wasn't found, under No manager. A click opens the person.
// Freewheel: People | Org chart is a segmented control of links (not tabs), and each person on the chart is a link.
// Freewheel (plan §9j F12, decided default 2, catalogue [~]): a manager must be in People, so nobody is listed under
// No manager; Leo and Aisha are on the chart under their managers.

for (const who of ["wade", "maya"] as const) {
  test(`${who} sees Fernwood's Org chart`, async ({ page }) => {
    await signIn(page, "fernwood", `${who}@fernwood.dev`);
    await page.getByRole("link", { name: /^People/ }).first().click();
    await page.getByRole("navigation", { name: "People or Org chart" }).getByRole("link", { name: "Org chart" }).click();
    const chart = page.getByLabel("Org chart", { exact: true });
    await expect(chart.getByRole("link")).toHaveCount(14);
    for (const name of ["Wade Wilson", "Priya Nair", "Dev Kumar", "Krishna", "Lena Ortiz"]) await expect(chart.getByRole("link", { name: new RegExp(`^. ${name}`) })).toBeVisible();
    await expect(page.getByRole("region", { name: "No manager" })).toHaveCount(0);
    await expect(chart.getByRole("link", { name: /Leo Grant/ })).toBeVisible();
    await expect(chart.getByRole("link", { name: /Aisha Khan/ })).toBeVisible();
    // Read only: no buttons to add or import here.
    await expect(page.getByRole("button", { name: "Add a person" })).toHaveCount(0);
    await chart.getByRole("link", { name: /Maya Chen/ }).click();
    await expect(page.getByRole("dialog", { name: "Maya Chen" }).getByText("maya@fernwood.dev")).toBeVisible();
  });
}
