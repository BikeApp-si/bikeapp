// What the Customize flows share (customize, customize-form, moves): opening an app's Customize and saying something
// in its chat. Freewheel's Data | Customize are links in the app's top bar (Bike 1's were tabs), and the chat's box is
// "Tell Bike what to change in …" (Bike 1's "Message").
import { expect, type Page } from "@playwright/test";
import { host } from "../helpers.ts";

// Freewheel draws both the picture and the text on the server and shows one, so the panel is its top line and the
// view on show (Bike 1 drew only the one on show).
export const panel = (page: Page) => page.locator("div.w-\\[560px\\]").locator(":scope > div.h-14, [data-view]").filter({ visible: true });
export const customizeTab = (page: Page) => page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Customize" });
export const dataTab = (page: Page) => page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Data" });
export const message = (page: Page) => page.getByRole("textbox", { name: /^Tell Bike what to change in / });

export async function openCustomize(page: Page, sub: string, app: string) {
  await page.goto(host(sub, "/home"));
  await page.getByRole("link", { name: app }).first().click();
  await customizeTab(page).click();
  await expect(page.getByText(`How ${app} works`)).toBeVisible();
}

export async function say(page: Page, text: string) {
  await message(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}
