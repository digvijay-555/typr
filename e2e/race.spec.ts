import crypto from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const API_URL = "http://localhost:4000";

async function registerInBrowser(page: Page, label: string) {
  const suffix = crypto.randomUUID().slice(0, 6);
  const username = `${label}_${suffix}`.slice(0, 20);
  const email = `${label}_${suffix}@example.com`;
  const password = "E2ePassword123!";

  await page.goto("/register");
  await page.fill("#username", username);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.fill("#confirmPassword", password);
  await page.click('button[type="submit"]');
  await page.waitForURL("http://localhost:3000/");

  return { username, email, password };
}

test.describe("Typr multiplayer end-to-end acceptance", () => {
  test("runs full live synchronized race across players, spectators, reconnect, and persistence with dark-only UI", async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext();
    const p2Ctx = await browser.newContext();
    const specCtx = await browser.newContext();
    const lateSpecCtx = await browser.newContext();

    const hostPage = await hostCtx.newPage();
    const p2Page = await p2Ctx.newPage();
    const specPage = await specCtx.newPage();
    const lateSpecPage = await lateSpecCtx.newPage();

    const consoleErrors: string[] = [];
    for (const p of [hostPage, p2Page, specPage, lateSpecPage]) {
      p.on("pageerror", (err) => consoleErrors.push(err.message));
      p.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
    }

    try {
      const hostUser = await registerInBrowser(hostPage, "ehost");
      const p2User = await registerInBrowser(p2Page, "ep2");
      await registerInBrowser(specPage, "espec");
      await registerInBrowser(lateSpecPage, "elate");

      // Verify Typr branding is reflected on the page (never NeonType) and dark-only surface
      await expect(hostPage).toHaveTitle(/Typr/i);
      await expect(hostPage.locator("header")).toContainText("TYPR");
      await expect(hostPage.locator("body")).not.toContainText(/neontype/i);
      const bgColor = await hostPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bgColor).toBe("rgb(5, 5, 5)");
      const navStyles = await hostPage.locator("header").evaluate((el) => {
        const s = getComputedStyle(el);
        return { position: s.position, backgroundColor: s.backgroundColor };
      });
      expect(navStyles.position).toBe("static");
      expect(navStyles.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      for (const href of ["/", "/compete", "/history", "/leaderboard", "/profile"]) {
        await expect(hostPage.locator(`header a[href="${href}"] svg`)).toBeVisible();
      }

      // Host navigates to Compete mode and creates an EASY room
      await hostPage.click('a[href="/compete"]');
      await hostPage.waitForURL("**/compete");
      await hostPage.click('a[href="/rooms/new"]');
      await hostPage.waitForURL("**/rooms/new");
      await hostPage.click('button:has-text("EASY")');
      await hostPage.click('button[type="submit"]');
      await hostPage.waitForURL(/\/rooms\/[A-Z0-9]+$/);

      const roomUrl = hostPage.url();
      const roomCode = roomUrl.split("/").pop()!;

      // Player 2 joins as Player
      await p2Page.goto(`/rooms/${roomCode}`);
      await p2Page.click('button:has-text("Join as Player")');
      await expect(p2Page.getByText("2 / 10 PLAYERS")).toBeVisible();

      // Spectator joins as Spectator
      await specPage.goto(`/rooms/${roomCode}`);
      await specPage.click('button:has-text("Join as Spectator")');
      await expect(specPage.getByText(/joined as a Spectator/i)).toBeVisible();

      // Host toggles Numbers ON and switches Test Mode/Limit live in lobby -> Spectator observes updates
      await hostPage.getByTestId("mode-time").click();
      await hostPage.getByTestId("time-limit-15").click();
      await expect(specPage.getByTestId("readonly-test-config")).toContainText("15s LIMIT");

      await hostPage.getByTestId("mode-words").click();
      await hostPage.getByTestId("word-count-25").click();
      await expect(specPage.getByTestId("readonly-test-config")).toContainText("25 WORDS");

      await hostPage.getByTestId("toggle-numbers").click();
      await expect(hostPage.getByTestId("toggle-numbers")).toHaveAttribute("aria-pressed", "true");
      await expect(specPage.getByTestId("readonly-toggle-numbers")).toContainText("ON");

      // Both players mark ready; Host sees Start Race enabled and starts
      await hostPage.click('button:has-text("Mark Ready")');
      await p2Page.click('button:has-text("Mark Ready")');

      const startBtn = hostPage.locator('button:has-text("Start Race")');
      await expect(startBtn).toBeEnabled();
      await startBtn.click();

      // All 3 browsers enter countdown then RUNNING with the same passage
      await expect(hostPage.getByText("RACE STARTS IN")).toBeVisible();
      await expect(p2Page.getByText("RACE STARTS IN")).toBeVisible();
      await expect(specPage.getByText("RACE STARTS IN")).toBeVisible();

      const hostInput = hostPage.locator("#race-typing-input");
      const p2Input = p2Page.locator("#race-typing-input");
      await expect(hostInput).toBeEnabled({ timeout: 10_000 });
      await expect(p2Input).toBeEnabled({ timeout: 10_000 });
      const raceInputBox = await hostInput.boundingBox();
      expect(raceInputBox).not.toBeNull();
      expect(raceInputBox!.width).toBeLessThanOrEqual(2);
      expect(raceInputBox!.height).toBeLessThanOrEqual(2);
      await expect(hostPage.getByTestId("race-focus-blur")).toHaveCount(0);
      await expect(specPage.getByTestId("race-focus-blur")).toHaveCount(0);
      await expect(specPage.getByText("SPECTATOR MODE — READ-ONLY LIVE TELEMETRY")).toBeVisible();
      await expect(specPage.locator("#race-typing-input")).toHaveCount(0);

      // Extract passage text from Host and Spectator to confirm identical text
      const extractPassage = async (page: Page) =>
        page.locator("section:has-text('THE PASSAGE') div.select-none span").allInnerTexts();

      const hostChars = await extractPassage(hostPage);
      const specChars = await extractPassage(specPage);
      const promptText = hostChars.join("");
      expect(promptText.length).toBeGreaterThan(20);
      expect(promptText).toMatch(/\d/);
      expect(specChars.join("")).toBe(promptText);

      // Paste is disabled in race input
      await hostInput.evaluate((el) => {
        const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
      });
      await expect(hostPage.getByText("Paste is disabled in competitive races.")).toBeVisible();

      // Host types directly over passage -> background blurs on first key press (Spectator unaffected)
      const hostPrefix = promptText.slice(0, 28);
      const expectedHostPct = `${Number(((hostPrefix.length / promptText.length) * 100).toFixed(2)).toFixed(0)}%`;
      await hostPage.locator("section:has-text('THE PASSAGE') div.select-none").click();
      await expect(hostInput).toBeFocused();
      await hostInput.pressSequentially(hostPrefix, { delay: 30 });
      await expect(hostPage.getByTestId("race-focus-blur")).toBeVisible();
      await expect(specPage.getByTestId("race-focus-blur")).toHaveCount(0);
      await expect(p2Page.locator(`li:has-text("${hostUser.username}") span.w-12`)).toHaveText(
        expectedHostPct,
      );
      await expect(specPage.locator(`li:has-text("${hostUser.username}") span.w-12`)).toHaveText(
        expectedHostPct,
      );

      // Late spectator enters mid-race, cannot join as player, joins as spectator and sees live snapshot
      await lateSpecPage.goto(`/rooms/${roomCode}`);
      await expect(lateSpecPage.locator('button:has-text("Join as Player")')).toBeDisabled();
      await lateSpecPage.click('button:has-text("Join as Spectator")');
      await expect(lateSpecPage.getByText("SPECTATOR MODE — READ-ONLY LIVE TELEMETRY")).toBeVisible();
      await expect(
        lateSpecPage.locator(`li:has-text("${hostUser.username}") span.w-12`),
      ).toHaveText(expectedHostPct);

      // P2 types 18 chars, waits for server progress confirmation, reloads page (disconnect + reconnect),
      // and recovers server-accepted progress
      const p2Prefix = promptText.slice(0, 18);
      const expectedP2Pct = `${Number(((p2Prefix.length / promptText.length) * 100).toFixed(2)).toFixed(0)}%`;
      await p2Input.focus();
      await p2Input.press("End");
      await p2Input.pressSequentially(p2Prefix, { delay: 30 });
      await expect(hostPage.locator(`li:has-text("${p2User.username}") span.w-12`)).toHaveText(
        expectedP2Pct,
      );

      await p2Page.reload();
      await expect(p2Page.locator("#race-typing-input")).toHaveValue(p2Prefix, { timeout: 10_000 });

      // Host finishes first -> verify Host's timer freezes immediately while P2 hasn't finished yet
      await hostInput.focus();
      await hostInput.press("End");
      await hostInput.pressSequentially(promptText.slice(28), { delay: 30 });
      await expect(hostPage.getByText("Finished (server verified)")).toBeVisible();
      await expect(hostPage.getByTestId("race-focus-blur")).toHaveCount(0);
      await expect(hostPage.getByText("FINISH TIME")).toBeVisible();
      const frozenTime = await hostPage.getByTestId("race-timer-value").innerText();
      await hostPage.waitForTimeout(350);
      await expect(hostPage.getByTestId("race-timer-value")).toHaveText(frozenTime);

      const recoveredP2Input = p2Page.locator("#race-typing-input");
      await recoveredP2Input.focus();
      await recoveredP2Input.press("End");
      await recoveredP2Input.pressSequentially(promptText.slice(18), { delay: 30 });

      // All 4 browsers show identical completed race results
      for (const p of [hostPage, p2Page, specPage, lateSpecPage]) {
        await expect(p.getByText(/RACE COMPLETED/i)).toBeVisible({ timeout: 10_000 });
        await expect(p.getByText(`Winner: ${hostUser.username}`)).toBeVisible();
      }

      // Persisted race history & stats appear in Host's Profile & History pages
      await hostPage.goto("/history");
      await expect(hostPage.getByText(`#${roomCode}`)).toBeVisible();
      await expect(hostPage.getByText("#1 / 2")).toBeVisible();

      await hostPage.goto("/profile");
      await expect(hostPage.getByTestId("multiplayer-analytics-view")).toBeVisible();
      await expect(hostPage.getByText("Best Completion Time by Difficulty")).toBeVisible();
      await expect(hostPage.getByTestId("multiplayer-speed-chart")).toBeVisible();
      await expect(hostPage.getByTestId("multiplayer-accuracy-chart")).toBeVisible();
      await expect(hostPage.getByTestId("multiplayer-recent-table")).toContainText(`#${roomCode}`);

      await hostPage.getByTestId("profile-tab-solo").click();
      await expect(hostPage.getByTestId("solo-analytics-view")).toBeVisible();
      await hostPage.getByTestId("profile-tab-multiplayer").click();
      await expect(hostPage.getByTestId("multiplayer-analytics-view")).toBeVisible();

      expect(consoleErrors).toEqual([]);
    } finally {
      await hostCtx.close();
      await p2Ctx.close();
      await specCtx.close();
      await lateSpecCtx.close();
    }
  });

  test("enforces 10-player capacity in browser and allows 11th user as spectator", async ({
    browser,
    request,
  }) => {
    // Register 10 players and fill room via HTTP API
    const tokens: Array<{ cookie: string; csrf: string }> = [];
    for (let i = 0; i < 10; i++) {
      const suffix = crypto.randomUUID().slice(0, 6);
      const res = await request.post(`${API_URL}/api/auth/register`, {
        data: {
          username: `cap_${i}_${suffix}`,
          email: `cap_${i}_${suffix}@example.com`,
          password: "CapPassword123!",
          confirmPassword: "CapPassword123!",
        },
      });
      expect(res.status()).toBe(201);
      const body = await res.json();
      const setCookie = res.headers()["set-cookie"] ?? "";
      const sessionPair = setCookie.split(";")[0]!;
      tokens.push({ cookie: sessionPair, csrf: body.csrfToken });
    }

    const host = tokens[0]!;
    const createRes = await request.post(`${API_URL}/api/rooms`, {
      headers: { Cookie: host.cookie, "x-csrf-token": host.csrf },
      data: { difficulty: "MEDIUM" },
    });
    expect(createRes.status()).toBe(201);
    const { room } = await createRes.json();

    for (let i = 1; i < 10; i++) {
      const joinRes = await request.post(`${API_URL}/api/rooms/${room.roomCode}/join`, {
        headers: { Cookie: tokens[i]!.cookie, "x-csrf-token": tokens[i]!.csrf },
        data: { role: "PLAYER" },
      });
      expect(joinRes.status()).toBe(200);
    }

    // 11th user opens browser -> Player join disabled, Spectator join succeeds
    const eleventhCtx = await browser.newContext();
    const eleventhPage = await eleventhCtx.newPage();
    try {
      await registerInBrowser(eleventhPage, "eleven");
      await eleventhPage.goto(`/rooms/${room.roomCode}`);

      await expect(eleventhPage.getByText(/Room is full \(10\/10 players\)/i)).toBeVisible();
      await expect(eleventhPage.locator('button:has-text("Join as Player")')).toBeDisabled();

      await eleventhPage.click('button:has-text("Join as Spectator")');
      await expect(eleventhPage.getByText("10 / 10 PLAYERS")).toBeVisible();
      await expect(eleventhPage.getByText("1 SPECTATORS")).toBeVisible();
      await expect(eleventhPage.getByText(/joined as a Spectator/i)).toBeVisible();
    } finally {
      await eleventhCtx.close();
    }
  });

  test("Single Player run freezes timer on finish and posts score to Global Leaderboard", async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      const user = await registerInBrowser(page, "solo");
      // Home screen (/) renders centered, decluttered Single Player mode directly (no header box, no bottom stats, single-line filters, 3-line passage)
      await expect(page).toHaveURL("http://localhost:3000/");
      await expect(page.getByText("Solo Time Trial & Practice")).toHaveCount(0);
      await expect(page.getByText("Solo Personal Bests")).toHaveCount(0);
      await expect(page.getByText("Recent Single Player Runs")).toHaveCount(0);
      const filterBarBox = await page.getByTestId("practice-filter-bar").boundingBox();
      expect(filterBarBox).not.toBeNull();
      expect(filterBarBox!.height).toBeLessThanOrEqual(52);
      const viewport = page.viewportSize()!;
      const surfaceBox = await page.getByTestId("practice-typing-surface").boundingBox();
      expect(surfaceBox).not.toBeNull();
      const surfaceCenterX = surfaceBox!.x + surfaceBox!.width / 2;
      expect(Math.abs(surfaceCenterX - viewport.width / 2)).toBeLessThanOrEqual(40);

      await page.click('button:has-text("EASY")');
      const input = page.locator("#practice-typing-input");
      await expect(input).toBeEnabled();
      const practiceBox = await input.boundingBox();
      expect(practiceBox).not.toBeNull();
      expect(practiceBox!.width).toBeLessThanOrEqual(2);
      expect(practiceBox!.height).toBeLessThanOrEqual(2);
      const threeLineBox = await page.getByTestId("three-line-passage").boundingBox();
      expect(threeLineBox).not.toBeNull();
      expect(Math.round(threeLineBox!.height)).toBe(162);
      await expect(page.getByTestId("practice-focus-blur")).toHaveCount(0);

      // Switch to 10 words + enable Numbers and disable Punctuation + Capitals in Single Player mode
      await page.getByTestId("mode-words").click();
      await page.getByTestId("word-count-10").click();
      await page.getByTestId("toggle-numbers").click();
      await expect(page.getByTestId("toggle-numbers")).toHaveAttribute("aria-pressed", "true");
      await page.getByTestId("toggle-punctuation").click();
      await expect(page.getByTestId("toggle-punctuation")).toHaveAttribute("aria-pressed", "false");
      await page.getByTestId("toggle-capitals").click();
      await expect(page.getByTestId("toggle-capitals")).toHaveAttribute("aria-pressed", "false");

      const readSoloPassage = async () => {
        const chars = await page
          .locator("section:has(#practice-typing-input) div.select-none span")
          .allInnerTexts();
        return chars.join("");
      };

      // Extract active passage and confirm modifiers + exact 10 words applied
      await expect.poll(readSoloPassage).toMatch(/^(?=.*\d)[a-z0-9 ]+$/);
      expect((await readSoloPassage()).trim().split(/\s+/)).toHaveLength(10);

      // Verify TIME mode options load long timed passages and 3-line window auto-scrolls typed lines upward
      await page.getByTestId("mode-time").click();
      await page.getByTestId("time-limit-15").click();
      await expect(page.getByTestId("practice-timer")).toContainText("TIME LIMIT: 15s");
      await expect.poll(async () => (await readSoloPassage()).trim().split(/\s+/).length).toBeGreaterThanOrEqual(90);
      const longPromptPrefix = (await readSoloPassage()).slice(0, 90);
      await page.getByTestId("three-line-passage").click();
      await input.pressSequentially(longPromptPrefix, { delay: 22 });
      await expect
        .poll(() => page.getByTestId("three-line-passage").evaluate((el) => el.scrollTop))
        .toBeGreaterThanOrEqual(40);

      await page.getByTestId("mode-words").click();
      await page.getByTestId("word-count-10").click();

      // Reload page and confirm Single Player settings (including 10 words & modifiers) stay persisted
      await page.reload();
      await expect(input).toBeEnabled();
      await expect(page.getByTestId("word-count-10")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("toggle-numbers")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("toggle-punctuation")).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId("toggle-capitals")).toHaveAttribute("aria-pressed", "false");
      await expect.poll(readSoloPassage).toMatch(/^(?=.*\d)[a-z0-9 ]+$/);
      expect((await readSoloPassage()).trim().split(/\s+/)).toHaveLength(10);

      // Switch to another navigation tab and back to Home (Single Player) -> settings still persist
      await page.click('a[href="/leaderboard"]');
      await page.waitForURL("**/leaderboard");
      await page.locator("nav a[href='/']").click();
      await page.waitForURL("http://localhost:3000/");
      await expect(input).toBeEnabled();
      await expect(page.getByTestId("toggle-numbers")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("toggle-punctuation")).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId("toggle-capitals")).toHaveAttribute("aria-pressed", "false");
      await expect.poll(readSoloPassage).toMatch(/^(?=.*\d)[a-z0-9 ]+$/);

      // Press first key directly on the passage -> verify background blur turns on, then Tab + Enter reloads & restores background
      const textBeforeReload = await readSoloPassage();
      await page.locator("section:has(#practice-typing-input) div.select-none").click();
      await expect(input).toBeFocused();
      await page.keyboard.type(textBeforeReload.slice(0, 1));
      await expect(page.getByTestId("practice-focus-blur")).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("reload-text-button")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect.poll(readSoloPassage).not.toBe(textBeforeReload);
      await expect(page.getByTestId("practice-focus-blur")).toHaveCount(0);
      await expect.poll(readSoloPassage).toMatch(/^(?=.*\d)[a-z0-9 ]+$/);
      await expect(input).toBeFocused();

      const promptText = await readSoloPassage();
      expect(promptText.length).toBeGreaterThan(20);
      expect(promptText).toMatch(/^[a-z0-9 ]+$/);
      expect(promptText).toMatch(/\d/);

      // Verify paste is blocked in Single Player mode
      await input.evaluate((el) => {
        const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
      });
      await expect(page.getByText("Paste is disabled for Global Leaderboard runs.")).toBeVisible();

      // Intentionally mistype the first word without fixing it, finish the rest of the passage ->
      // mistyped word is marked wrong and test still finishes immediately with frozen timer.
      const firstSpaceIdx = promptText.indexOf(" ");
      expect(firstSpaceIdx).toBeGreaterThan(0);
      const wrongFirstChar = promptText[0] === "x" ? "z" : "x";
      const wrongSecondChar = promptText[1] === "q" ? "k" : "q";
      const inputWithMistake =
        firstSpaceIdx >= 2
          ? `${wrongFirstChar}${wrongSecondChar}${promptText.slice(2)}`
          : `${wrongFirstChar}${promptText.slice(1)}`;

      await input.focus();
      await input.pressSequentially(inputWithMistake, { delay: 55 });

      await expect(page.locator('[data-wrong-word="true"]')).toHaveCount(firstSpaceIdx);
      await expect(page.getByText(/VERIFIED SOLO RUN/i)).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("practice-focus-blur")).toHaveCount(0);
      await expect(page.getByText("FINISH TIME")).toBeVisible();
      const frozenTime = await page.getByTestId("practice-timer-value").innerText();
      await page.waitForTimeout(300);
      await expect(page.getByTestId("practice-timer-value")).toHaveText(frozenTime);

      await page.click('a:has-text("Global Leaderboard")');
      await page.waitForURL("**/leaderboard");
      await expect(page.getByText(user.username).first()).toBeVisible();
      await page.click('button:has-text("Easy")');
      await expect(page.locator("table")).toContainText(user.username);
      await page.getByTestId("leaderboard-mode-words_10").click();
      await expect(page.locator("table")).toContainText(user.username);
      await expect(page.locator("table")).toContainText("10W");

      await page.goto("/profile");
      await expect(page.getByTestId("solo-analytics-view")).toBeVisible();
      await expect(page.getByTestId("personalization-panel")).toHaveCount(0);
      await expect(page.getByTestId("solo-speed-chart")).toBeVisible();
      await expect(page.getByTestId("solo-accuracy-chart")).toBeVisible();
      await expect(page.getByTestId("solo-recent-table")).toContainText("EASY");
      await expect(page.getByTestId("solo-recent-table").locator("tbody tr")).toHaveCount(1);

      await page.getByTestId("profile-tab-multiplayer").click();
      await expect(page.getByTestId("multiplayer-analytics-view")).toBeVisible();
      await expect(page.getByTestId("multiplayer-speed-chart")).toBeVisible();

      // Switch to Deeper Insights tab for missed keys, confusion pairs, visible bigrams, and heatmap
      await page.getByTestId("profile-tab-insights").click();
      await expect(page.getByTestId("deeper-insights-view")).toBeVisible();
      await expect(page.getByTestId("personalization-panel")).toBeVisible();
      await expect(page.getByTestId("weak-keys-list")).toContainText(
        promptText[0]!.toUpperCase(),
      );
      await expect(page.getByTestId("all-key-breakdown-table")).toContainText(
        promptText[0]!.toUpperCase(),
      );
      if (firstSpaceIdx >= 2 && /^[a-z]{2}$/i.test(promptText.slice(0, 2))) {
        const expectedBigram = `${promptText[0]}${promptText[1]}`.toLowerCase();
        await expect(page.getByTestId("weak-bigrams-list")).toContainText(expectedBigram);
      }

      // Jump from Deeper Insights panel straight into Adaptive Drill mode
      await page.getByTestId("practice-weak-keys-link").click();
      await page.waitForURL("**/?focus=adaptive");
      await expect(page.getByTestId("toggle-adaptive")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("adaptive-targets-badge")).toBeVisible();
      await expect(page.getByTestId("adaptive-targets-badge")).toContainText("FOCUS:");
    } finally {
      await ctx.close();
    }
  });
});
