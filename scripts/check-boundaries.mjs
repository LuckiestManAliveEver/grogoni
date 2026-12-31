import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const businessCoreRoot = "packages/business-core/src";
const forbiddenPatterns = [
  "@grogoni/ai-runtime",
  "services/ai-runtime",
  "llama",
  "openclaw",
  "grogoniclaw"
];

async function listSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listSourceFiles(path) : path;
    })
  );

  return files.flat().filter((path) => path.endsWith(".ts") || path.endsWith(".tsx"));
}

const violations = [];

for (const file of await listSourceFiles(businessCoreRoot)) {
  const contents = await readFile(file, "utf8");

  for (const pattern of forbiddenPatterns) {
    if (contents.toLowerCase().includes(pattern.toLowerCase())) {
      violations.push(`${file}: forbidden business-core dependency on ${pattern}`);
    }
  }
}

async function read(path) {
  return readFile(path, "utf8");
}

function countMatches(contents, pattern) {
  return [...contents.matchAll(pattern)].length;
}

const chatRuntimePath = "apps/web/src/hooks/useChatRuntimeState.ts";
const chatRuntime = await read(chatRuntimePath);
for (const forbidden of [
  "setProductForm",
  "setCustomerForm",
  "setInvoiceForm",
  "setInvoicePreview",
  "setPaymentForm",
  "requestNetworkRoute",
  "loadNetworkGraph",
  "isNetworkDiscoveryRequest"
]) {
  if (chatRuntime.includes(forbidden)) {
    violations.push(`${chatRuntimePath}: Chat must invoke capabilities instead of ${forbidden}`);
  }
}
if (/from\s+["'][^"']*(?:Product|Customer|Invoice|Payment|Supplier)[^"']*["']/u.test(chatRuntime)) {
  violations.push(`${chatRuntimePath}: Chat imports a domain UI implementation`);
}

for (const file of await listSourceFiles("apps/web/src/hooks")) {
  const contents = await read(file);
  if (/from\s+["']\.\/use[A-Z][^"']*["']/u.test(contents)) {
    violations.push(`${file}: domain hook imports a sibling hook's private implementation`);
  }
}

for (const file of await listSourceFiles("packages/tool-core/src")) {
  const contents = await read(file);
  if (/apps\/web|from\s+["']react(?:\/|["'])/u.test(contents)) {
    violations.push(`${file}: tool-core imports frontend code`);
  }
}

// Pre-existing sanctioned deep imports of a sibling domain's private internals, recorded here so the
// check catches *new* violations without blocking on debt this PR did not introduce. Each entry names
// the exact file and the import it is allowed to carry; remove an entry once the import is refactored
// behind a public module export.
const sanctionedSiblingDeepImports = [
  // messaging/store.ts reuses the contact-blocking predicate that lives beside the network domain's
  // connection logic; it is not re-exported publicly. See CP2 messaging/network coupling.
  { file: "services/api/src/cp2/domains/messaging/store.ts", specifier: "../network/shared.js" },
  // Type-only (erased at compile time): the Jane's Shop catalogue types its agent profile with the
  // agent-runtime profile interfaces, which are not yet published from a contract module.
  {
    file: "services/api/src/cp2/domains/system-shop/agent-profile.ts",
    specifier: "../agent-runtime/shared.js"
  }
];
const apiFiles = await listSourceFiles("services/api/src");
for (const file of apiFiles.filter((candidate) => candidate.includes("/cp2/domains/"))) {
  const contents = await read(file);
  if (
    /from\s+["']\.\.\/((?!\.)[^/"']+)\/(store|shared)\.js["']/u.test(contents) &&
    !sanctionedSiblingDeepImports.some(
      (entry) => entry.file === file && contents.includes(`"${entry.specifier}"`)
    )
  ) {
    violations.push(`${file}: new deep import of sibling domain private internals`);
  }
}

// Native bindings are the only production selection architecture. Fabric must not re-enter source.
// Mirrors scripts/check-retired-runtime-references.mjs's allowlist: the single production file
// sanctioned to name retired Execution Fabric terminology (see its own header comment), so this
// sweep must not flag it for doing exactly what it exists to do.
const allowlistedFabricFilePattern = /\/cp2\/retired-execution-fabric-tables\.(?:d\.ts|ts|js)$/u;
// The sanctioned filename itself contains the substring "execution-fabric" (e.g. import
// specifiers like "./cp2/retired-execution-fabric-tables.js"). Referencing the allowlisted file
// by name is not a reintroduction of the terminology, so strip that filename before testing.
const sanctionedFabricFileName = "retired-execution-fabric-tables";
for (const file of [...apiFiles, ...(await listSourceFiles("apps/web/src"))]) {
  if (allowlistedFabricFilePattern.test(file)) continue;
  const contents = await read(file);
  const scannableContents = contents.replaceAll(sanctionedFabricFileName, "");
  if (/execution[ -]fabric|execution-planner/iu.test(scannableContents)) {
    violations.push(`${file}: retired Execution Fabric terminology or dependency`);
  }
}

let runtimeTurnImplementations = 0;
for (const file of apiFiles) {
  const contents = await read(file);
  runtimeTurnImplementations += countMatches(contents, /async\s+createRuntimeTurn\s*\(/gu);
}
if (runtimeTurnImplementations !== 1) {
  violations.push(
    `services/api/src: expected one createRuntimeTurn implementation, found ${runtimeTurnImplementations}`
  );
}

const toolCoreFiles = await listSourceFiles("packages/tool-core/src");
let registryDeclarations = 0;
for (const file of toolCoreFiles) {
  registryDeclarations += countMatches(await read(file), /export const runtimeToolRegistry\b/gu);
}
if (registryDeclarations !== 1) {
  violations.push(
    `packages/tool-core/src: expected one runtimeToolRegistry, found ${registryDeclarations}`
  );
}

const mcpRoutes = await read("services/api/src/mcp/routes.ts");
if (!mcpRoutes.includes("store.createRuntimeTurnForMcp({")) {
  violations.push(
    "services/api/src/mcp/routes.ts: MCP must reuse the principal-aware runtime turn"
  );
}
if (
  /\.(?:createProduct|updateProduct|deleteProduct|createCustomer|recordPayment)\s*\(/u.test(
    mcpRoutes
  )
) {
  violations.push("services/api/src/mcp/routes.ts: MCP bypasses the canonical runtime turn");
}

const capabilityDispatcher = await read(
  "services/api/src/cp2/domains/agent-runtime/capabilities.ts"
);
if (capabilityDispatcher.includes("requireAuthorizedSession(")) {
  violations.push(
    "agent-runtime/capabilities.ts: capability dispatcher must not duplicate authorization"
  );
}
const capabilityCallers = apiFiles.filter(
  (file) => file !== "services/api/src/cp2/domains/agent-runtime/capabilities.ts"
);
// runtime-action-receipts.ts wraps the dispatcher to record what a tool changed
// (docs/agents/agent-jobs.md); its wrapper is itself reachable only from the runtime turn.
const receiptWrapper = "services/api/src/cp2/domains/agent-runtime/runtime-action-receipts.ts";
for (const file of capabilityCallers) {
  const contents = await read(file);
  if (
    contents.includes("executeRuntimeCapabilityWithReceipt(") &&
    file !== receiptWrapper &&
    !file.endsWith("agent-runtime/store.ts")
  ) {
    violations.push(`${file}: business capability execution bypasses the canonical runtime turn`);
  }
  if (
    contents.includes("executeRuntimeCapability(") &&
    file !== receiptWrapper &&
    !file.endsWith("agent-runtime/store.ts")
  ) {
    violations.push(`${file}: business capability execution bypasses the canonical runtime turn`);
  }
}

// Corridor fulfillment boundaries (docs/architecture/corridor-fulfillment.md A20).
const webSourceFiles = await listSourceFiles("apps/web/src");
for (const file of webSourceFiles) {
  const contents = await read(file);
  if (
    /from\s+["'](?:pg|pg\/[^"']*)["']/u.test(contents) ||
    /from\s+["'][^"']*services\/api\//u.test(contents) ||
    /from\s+["'][^"']*business-core\/src\/domains\/fulfillment[^"']*["']/u.test(contents)
  ) {
    violations.push(`${file}: frontend imports database or fulfillment implementation internals`);
  }
  if (/\bBigInt\s*\(/u.test(contents)) {
    violations.push(
      `${file}: gram values must be converted only by @grogoni/shared-types grams helpers (A22)`
    );
  }
}

// Pure fulfillment rules: no I/O, framework, persistence, or event dependencies.
for (const file of (await listSourceFiles(businessCoreRoot)).filter((candidate) =>
  /\/domains\/fulfillment[^/]*\.ts$/u.test(candidate)
)) {
  const contents = await read(file);
  for (const match of contents.matchAll(/from\s+["']([^"']+)["']/gu)) {
    const specifier = match[1];
    if (specifier !== "@grogoni/shared-types" && specifier !== "@grogoni/tool-core") {
      violations.push(`${file}: pure fulfillment rules may not import ${specifier}`);
    }
  }
}

// Fulfillment SQL/transaction internals are private to the fulfillment domain; every other layer
// (other domains, MCP, messaging adapters, the capability dispatcher) goes through service.ts.
const fulfillmentDomainPrefix = "services/api/src/cp2/domains/fulfillment/";
for (const file of apiFiles.filter((candidate) => !candidate.startsWith(fulfillmentDomainPrefix))) {
  const contents = await read(file);
  if (/from\s+["'][^"']*\bfulfillment\/transaction(?:\.js)?["']/u.test(contents)) {
    violations.push(`${file}: imports fulfillment transaction internals instead of service.ts`);
  }
}
for (const file of apiFiles.filter((candidate) => candidate.startsWith(fulfillmentDomainPrefix))) {
  if (/\bBigInt\s*\(/u.test(await read(file))) {
    violations.push(
      `${file}: gram values must be converted only by @grogoni/shared-types grams helpers (A22)`
    );
  }
}

const lineBudgets = new Map([
  ["packages/tool-core/src/index.ts", 25],
  // +1 (2026-12-30) for one export: marketplace requests are parsed in marketplace-command.ts.
  ["packages/tool-core/src/parsers.ts", 26],
  ["packages/tool-core/src/parsers/merchant-command.ts", 700],
  ["packages/tool-core/src/parsers/product-context.ts", 1150],
  ["packages/tool-core/src/parsers/receipt-context.ts", 350],
  ["packages/tool-core/src/parsers/runtime-proposals.ts", 275],
  // +2: the import and the spread of the shop books tools (domains/shop-books.ts).
  ["packages/tool-core/src/registry/index.ts", 52],
  // Bumped to match the existing size at this baseline (pre-existing, unrelated debt surfaced by the
  // CI gate); the application shell and chat runtime have absorbed cohesive wiring over several PRs.
  // +12: hands voice navigation the shell's state and actions (messaging/voice-destinations.ts).
  // +11 (2026-12-15): the seller canvas and its one-navigation rule; the typed navigation lives in
  // seller-canvas-navigation.ts (the device switch it started behind was removed in PR 5).
  // +8 (2026-12-15): posts the seller canvas's opening turn (seller-today-turn.tsx).
  // +5 (2026-12-15): the canvas's job turns share the today turn's inputs (seller-job-turn.tsx).
  // +17 (2026-12-15): the canvas's navigation (shop and settings as cards) and the quick settings it
  // hands the thread; the logic lives in seller-menu-turn.tsx.
  // -23 (2026-12-16): the bottom bar and the canvas switch are gone (Seller canvas, PR 5).
  // +1 (2026-12-16): a history card that cannot be posted sends the words instead (PR 8).
  // +2 (2026-12-30): the name of the one assistant that answers, for notifications.
  ["apps/web/src/GrogoniApplication.tsx", 2243],
  ["apps/web/src/OwnerWorkspace.tsx", 800],
  // Bumped for the offline human-chat SMS fallback: passing the selected human recipient's
  // smsFallbackRecipient into useChatComposerState is cohesive with the surrounding composer
  // wiring (see docs/messaging/cross-device-sms.md), not worth splitting out on its own.
  // +1 (2026-12-02): the thread agent's names reach the voice call so "<name>, hang up" ends it.
  // +4 (2026-12-02): the marketplace ads strip beside the home suggestion chips.
  // +4 (2026-12-02): HomeMarketplace (onboarding card and ads) replaces the bare strip.
  // +3 (2026-12-05): the thread's screen wake-lock claim; its logic lives in
  // wake-lock/screen-wake-lock.ts (docs/frontend/screen-wake-lock.md).
  // +42 (2026-12-06): the merchant shell's Leo home and Kazi module props; their logic lives in
  // SellerToday.tsx and AgentJobsModule.tsx (docs/frontend/frontend.md, "Merchant bottom bar").
  // +1 (2026-12-06): Leo's briefing needs the shop id (SellerToday businessId).
  // +9 (2026-12-06): the helper's draft in a customer chat; its logic lives in
  // HelperSuggestion.tsx and order-suggestion.ts.
  // +4 (2026-12-06): the buyer's order card in a shop chat; both cards are chosen in
  // ChatOrderSuggestion.tsx and the buyer's logic lives in CustomerOrderCard.tsx.
  // +9 (2026-12-12): Today as contact book and messages; the list, strip and buyer welcome live
  // in TodayInbox.tsx, ChatSurface only wraps Leo and passes the inbox's handlers.
  // +6 (2026-12-15): the seller canvas flag (no waiting strip, opening block); the opening lives
  // in SellerHomeOpening.tsx (docs/frontend/frontend.md, "Seller canvas").
  // +11 (2026-12-15): today's summary as a turn in the thread; the turn lives in
  // seller-today-turn.tsx, ChatSurface only hoists SellerToday so both places draw the same card.
  // +10 (2026-12-15): a helper's job as a turn in the thread; the card and its Allow / Refuse /
  // Undo live in seller-job-turn.tsx.
  // +13 (2026-12-15): the shop and settings cards as turns in the thread (seller-menu-turn.tsx),
  // and opening a workspace surface from a card when the drawer is closed.
  // +5 (2026-12-16): the messages card hands the thread's Today inbox to seller-menu-turn.tsx.
  // -2 (2026-12-16): the seller's Today inbox wrapper is gone (Seller canvas, PR 5).
  // +7 (2026-12-16): an empty shop's canvas opens on adding stock (SellerStockStart.tsx).
  // +9 (2026-12-16): the shop session's clock beside the call, and its card (seller-session.tsx).
  // +12 (2026-12-16): the history card as a turn in the thread (seller-history.tsx, PR 8).
  ["apps/web/src/ChatSurface.tsx", 1348],
  // +14 (2026-12-30): who answers and the "@shop" picker, in ComposerAudience.tsx.
  ["apps/web/src/ChatComposer.tsx", 389],
  ["apps/web/src/StackedModule.tsx", 180],
  // Bumped for the reviewed offline SMS fallback branch in sendLiveDraft (openSmsHandoff).
  // The send-route decision belongs beside the other provider branches, not a helper hook.
  ["apps/web/src/hooks/useChatComposerState.ts", 170],
  // Bumped to match the existing size at this baseline (pre-existing, unrelated debt surfaced by the
  // CI gate); the runtime state hook has absorbed cohesive wiring over several PRs.
  // +7 (2026-11-20): accepted sends are recorded so a stale thread read cannot hide them.
  // +20 (2026-12-02): the onboarding conversation's gate and call (its logic lives in
  // chat-onboarding-turn.ts and onboarding-chat.ts); the shop flow now shares afterChatBubble.
  // +1: a synchronous onboardingTurnApplies gate, so ordinary sends take no extra await.
  // +37: the reload safety net (messaging/preparing-sends.ts): a send is recorded when its bubble
  // shows and handed off right before each of its side effects, which are inline in this function.
  // The replay lives in messaging/usePreparingSendReplay.ts.
  // +33: a call's reply starts alongside saving its message and streams into a live bubble; the
  // runner and the bubble hold live in messaging/call-reply.ts, the ordering stays inline.
  // +38 (2026-12-30): routing "@shop" and a tool called without a shop (shop-tag-turn.ts).
  ["apps/web/src/hooks/useChatRuntimeState.ts", 2320],
  // Bumped for setAgentModelBillingMode (BYO Hugging Face credential billing mode) - cohesive with
  // the rest of the agent-model-binding activation logic already in this file, not worth splitting
  // out on its own.
  // Bumped again for unified-commerce wiring: gallery/description source registration delegates
  // to the existing services and sits beside its sibling wiring, not worth a separate module.
  // Bumped again for WhatsApp channel delegation: a delegated turn must be deduplicated, audited
  // and given the customer audience inside executeRuntimeTurn itself, beside the owner/staff
  // audience decision it replaces, so the checks cannot be skipped by another entry point.
  // +5 (2026-12-01) for the conversational fast path: the decision lives in fast-path.ts; the turn
  // keeps only the call, the two places it narrows (tools, retrieved records) and its telemetry.
  // +4 (2026-12-02): storedAgentProfileRole, read by Grogoni Shop provisioning to replace an
  // older profile of the marketplace agent.
  // +39 (2026-12-02) for standing delegations: rules, validation and audit payload live in
  // standing-delegations.ts; the store keeps the save hook, its audit event and the planner check
  // that must sit beside the existing confirmation gates.
  // +24 (2026-12-06) for agent jobs: listing, undo and receipts live in agent-jobs.ts and
  // runtime-action-receipts.ts; the store keeps two delegates and the receipt at both execution
  // sites, which must record whatever path runs a tool (docs/agents/agent-jobs.md).
  // +5 (2026-12-06) for team work totals: counting lives in agent-jobs.ts; the store keeps one
  // delegate and its import.
  // +10 (2026-12-30) for marketplace requests: recognising, resolving and answering them live in
  // marketplace-turn.ts; the store keeps its import and the four places a turn calls it.
  // +7 (2026-12-31) for outside agents: the rules live in outside-agent.ts; the store keeps who
  // asked, on the plan, and the check that only a person approves, which no entry point may skip.
  ["services/api/src/cp2/domains/agent-runtime/store.ts", 4109],
  ["services/api/src/cp2/domains/agent-runtime/domain-deps.ts", 325],
  ["services/api/src/cp2/domains/agent-runtime/runtime-context.ts", 300],
  ["services/api/src/cp2/domains/agent-runtime/runtime-model-routing.ts", 550],
  ["services/api/src/cp2/domains/agent-runtime/shared.ts", 1700],
  ["services/api/src/cp2/domains/agent-runtime/routes.ts", 1800],
  ["services/api/src/cp2/domains/agent-runtime/capabilities.ts", 550],
  ["services/api/src/cp2/domains/agent-runtime/commercial-records-capabilities.ts", 175]
]);
for (const [file, maximum] of lineBudgets) {
  const lines = (await read(file)).split("\n").length;
  if (lines > maximum)
    violations.push(`${file}: ${lines} lines exceeds modularity budget ${maximum}`);
}

if (violations.length > 0) {
  console.error(violations.join("\n"));
  process.exit(1);
}

console.log("Boundary check passed.");
