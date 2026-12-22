import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { base, org, credentials } = JSON.parse(readFileSync(0, "utf8"));
const { chromium } = createRequire(import.meta.url)(resolve(process.env.GIVEAID_PLAYWRIGHT_MODULE));
const root = `/organizations/${org}/manage`;
const common = ["/field-work", "/members"];
const roleRoutes = {
  OWNER: ["", "/work", "/campaigns", "/volunteer-oversight", "/calendar", ...common,
    "/finance", "/reports", "/feed", "/profile", "/legal", "/activity", "/feedback", "/account"],
  CAMPAIGN_MANAGER: ["/work", "/campaigns", ...common],
  VOLUNTEER_COORDINATOR: ["/work", "/operations", "/volunteers", ...common],
  FINANCE_MANAGER: ["/work", "/budget", ...common],
  STAFF: common,
};
const managementPages = [...new Set(Object.values(roleRoutes).flat())];
const adminRoutes = ["/admin", "/admin/organizations", "/admin/organization-directory", "/admin/catalogs",
  "/admin/file-incidents", "/admin/owner-profiles", "/admin/notifications"];
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const [role, login] of Object.entries(credentials)) {
    const context = await browser.newContext({ locale: "vi-VN", viewport: { width: 1600, height: 900 } });
    try {
      await context.addCookies([{ name: "giveaid-locale", value: "vi", url: base }]);
      const page = await context.newPage();
      const failures = [];
      page.on("pageerror", error => failures.push(error.message));
      page.on("response", response => {
        if (response.url().startsWith(base + "/") && response.status() >= 500) {
          failures.push(`${response.status()} ${new URL(response.url()).pathname}`);
        }
      });
      await page.goto(base + "/login");
      await page.locator("#login-email").fill(login.email);
      await page.locator("#login-password").fill(login.password);
      await page.locator("#login-password").press("Enter");
      const home = role === "ADMIN" ? "/admin" : role === "USER" ? "/" : root;
      await page.waitForURL(url => role === "USER" ? url.pathname === home : url.pathname.startsWith(home));
      let routes;
      if (role === "ADMIN") {
        routes = adminRoutes;
      } else if (role === "USER") {
        routes = ["/", "/chien-dich", "/bang-tin", "/account"];
      } else {
        const visible = roleRoutes[role];
        const menu = page.locator('nav[aria-label="Quản lý tổ chức"]');
        await menu.locator(`a[href="${root}${visible[0]}"]`).waitFor();
        for (const suffix of visible) {
          assert.equal(await menu.locator(`a[href="${root}${suffix}"]`).count(), 1, `${role}: missing ${suffix}`);
        }
        for (const suffix of managementPages.filter(value => !visible.includes(value))) {
          assert.equal(await menu.locator(`a[href="${root}${suffix}"]`).count(), 0, `${role}: exposed ${suffix}`);
        }
        routes = [...visible.map(suffix => root + suffix), root + "/notifications"];
      }
      for (const route of routes) {
        const response = await page.goto(base + route, { waitUntil: "domcontentloaded" });
        assert.equal(response?.status(), 200, `${role}: ${route}`);
        await page.locator("main").first().waitFor();
        await page.waitForTimeout(600);
        assert.equal(new URL(page.url()).pathname, route, `${role}: unexpected redirect on ${route}`);
      }
      assert.deepEqual(failures, [], `${role}: runtime errors`);
      console.log(`PASS ${role}: real sign-in, ${routes.length} routes, role menu and server errors`);
    } finally {
      await context.request.post(base + "/api/auth/logout", {
        headers: { "X-Requested-With": "GiveAid" },
      }).catch(() => {});
      await context.close();
    }
  }
} finally {
  await browser.close();
}
