import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A shop owner in seller mode navigates with one system: the one-canvas home, where Leo, Kazi,
// Duka and Mimi are asked for (docs/frontend/frontend.md, "Seller canvas"). The menu drawer and
// its top-bar button are for buyers and visitors only, and the old merchant workspace dashboard is
// replaced by Leo.
const grogoniApplication = readFileSync("apps/web/src/GrogoniApplication.tsx", "utf8");
const chatSurface = readFileSync("apps/web/src/ChatSurface.tsx", "utf8");
const agentProfile = readFileSync("apps/web/src/AgentProfileSurface.tsx", "utf8");

describe("merchant shell is the seller's only navigation", () => {
  it("gives a shop owner one navigation: the canvas, with no bar and no menu drawer", () => {
    expect(grogoniApplication).toContain(
      "const merchantShell = showsMerchantTabs && !isBusinessSetupOpen;"
    );
    expect(grogoniApplication).toContain("const sellerCanvas = merchantShell;");
    expect(grogoniApplication).not.toContain("MerchantTabBar");
    expect(existsSync("apps/web/src/MerchantTabBar.tsx")).toBe(false);
    expect(existsSync("apps/web/src/seller-canvas-preference.ts")).toBe(false);
    expect(grogoniApplication).toMatch(
      /\{!isAuthScreen && !merchantShell \? \(\s*<button\s+className="shell-menu-button"/u
    );
    expect(grogoniApplication).toMatch(/\{!isAuthScreen && !merchantShell \? \(\s*<MenuDrawer/u);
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
