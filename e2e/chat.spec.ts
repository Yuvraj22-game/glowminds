import { expect, test } from "@playwright/test";

test("sends a message and restores the conversation after refresh", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText("Connected");

  await page
    .getByRole("textbox", { name: "Write your message" })
    .fill("I have had a stressful day");
  await page.getByRole("button", { name: "Send message" }).click();
  const botReply = page.getByText(
    /AI helper is resting; please try again later|Mock wellness response\./,
  );
  await expect(botReply).toBeVisible();

  await page.reload();
  await expect(page.getByText("I have had a stressful day")).toBeVisible();
  await expect(botReply).toBeVisible();

  await page.getByRole("button", { name: "Clear my data" }).click();
  await expect(page.getByText("Hi there. I'm glad you're here.")).toBeVisible();
});
