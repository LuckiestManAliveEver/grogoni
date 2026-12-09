import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A shop owner in seller mode navigates with one system: the merchant bottom bar (Leo · Kazi ·
// Duka · Mimi). The menu drawer and its top-bar button are for buyers and visitors only, and the
// old merchant workspace dashboard is replaced by Leo (docs/frontend/frontend.md, "Merchant
// bottom bar").
const grogoniApplication = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
const chatSurface = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
const agentProfile = readFileSync("apps/web/src/AgentProfileSurface.tsx", "utf8");

describe("merchant shell is the seller's only navigation", () => {
  it("shows the bottom bar exactly when it hides the menu drawer and its button", () => {
    expect(grogoniApplication).toContain(
      "const merchantTabsVisible = showsMerchantTabs && !isBusinessSetupOpen;"
    );
    expect(grogoniApplication).toMatch(
      /\{!isAuthScreen && !merchantTabsVisible \? \(\s*<button\s+className="shell-menu-button"/u
    );
    expect(grogoniApplication).toMatch(
      /\{!isAuthScreen && !merchantTabsVisible \? \(\s*<MenuDrawer/u
    );
    expect(grogoniApplication).toMatch(/\{merchantTabsVisible \? \(\s*<MerchantTabBar/u);
  });

  it("leaves the round initial button to buyers, since Mimi opens the same settings", () => {
    expect(grogoniApplication).toMatch(
      /\{merchantTabsVisible \? null : \(\s*<button\s+className=\{\s*business === null\s*\? "icon-button shell-agent-button/u
    );
  });

  it("gives Mimi the drawer's Message history, Browse marketplace and Download app", () => {
    expect(grogoniApplication).toContain(
      "onMessageHistory={merchantTabsVisible ? openMessageHistory : null}"
    );
    expect(grogoniApplication).toContain(
      "onBrowseMarketplace={merchantTabsVisible ? browseShops : null}"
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
