import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A shop owner in seller mode navigates with one system: the one-canvas home, or the merchant
// bottom bar (Leo · Kazi · Duka · Mimi) when the canvas is switched off. The menu drawer and its
// top-bar button are for buyers and visitors only, and the old merchant workspace dashboard is
// replaced by Leo (docs/frontend/frontend.md, "Merchant bottom bar" and "Seller canvas").
const grogoniApplication = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
const chatSurface = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
const agentProfile = readFileSync("apps/web/src/AgentProfileSurface.tsx", "utf8");

describe("merchant shell is the seller's only navigation", () => {
  it("gives a shop owner one navigation: the canvas, or the bar when the canvas is off", () => {
    expect(grogoniApplication).toContain(
      "const merchantShell = showsMerchantTabs && !isBusinessSetupOpen;"
    );
    expect(grogoniApplication).toContain(
      "const sellerCanvas = merchantShell && sellerCanvasEnabled;"
    );
    expect(grogoniApplication).toContain(
      "const merchantTabsVisible = merchantShell && !sellerCanvas;"
    );
    expect(grogoniApplication).toMatch(
      /\{!isAuthScreen && !merchantShell \? \(\s*<button\s+className="shell-menu-button"/u
    );
    expect(grogoniApplication).toMatch(/\{!isAuthScreen && !merchantShell \? \(\s*<MenuDrawer/u);
    expect(grogoniApplication).toMatch(/\{merchantTabsVisible \? \(\s*<MerchantTabBar/u);
  });

  it("leaves the round initial button to buyers, since Mimi opens the same settings", () => {
    expect(grogoniApplication).toMatch(
      /\{merchantShell \? null : \(\s*<button\s+className=\{\s*business === null\s*\? "icon-button shell-agent-button/u
    );
  });

  it("gives Mimi the drawer's Message history, Browse marketplace and Download app", () => {
    expect(grogoniApplication).toContain(
      "onMessageHistory={merchantShell ? openMessageHistory : null}"
    );
    expect(grogoniApplication).toContain(
      "onBrowseMarketplace={merchantShell ? browseShops : null}"
    );
    expect(agentProfile).toContain("{mimiCopy.messageHistory}");
    expect(agentProfile).toContain("{mimiCopy.browseMarketplace}");
    expect(agentProfile).toContain("<AndroidDownloadLink />");
  });

  it("refreshes invoices each time Leo opens, as the retired dashboard did (audit A27/A28)", () => {
    expect(chatSurface).toMatch(
      /useEffect\(\(\) => \{\s*if \(showSellerToday\) onRefreshInvoices\(\);[\s\S]*?\}, \[showSellerToday\]\);/u
    );
  });

  it("no longer ships the merchant workspace dashboard", () => {
    expect(existsSync("apps/web/src/MerchantWorkspaceDashboard.tsx")).toBe(false);
    expect(chatSurface).not.toContain("businessDashboard");
  });
});
