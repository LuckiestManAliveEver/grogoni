import { StackedModule } from "./StackedModule";
import { parseAndroidRelease, defaultReleaseManifestUrl } from "./android-release";
import androidReleaseManifest from "../public/android/release.json";
import { isNativeDeviceHost } from "./device-messaging";
import "./menu-download.css";
import { AppearanceChoice } from "./AppearanceChoice";

const androidRelease = parseAndroidRelease(androidReleaseManifest, defaultReleaseManifestUrl);

export interface MenuDrawerProps {
  open: boolean;
  hasBusiness: boolean;
  /** No session, or only a device session with no shop: GrogoniApplication's showsSignInEntry. */
  signedOut: boolean;
  onClose: () => void;
  onBrowse: () => void;
  onMessageHistory: () => void;
  onGoToShop: () => void;
  onShopSettings: () => void;
  onAgentSettings: () => void;
  onAccountSettings: () => void;
  onSetUpShop: () => void;
  onLogIn: () => void;
  onSignUp: () => void;
}

/**
 * Grogoni Home's hamburger menu drawer: consolidates navigation the hamburger used to trigger
 * directly (Message history) alongside settings destinations that previously had no entry point
 * from the customer-facing shell (Shop/Agent/Account settings all live on the one
 * AgentProfileSurface page, opened here with a hint for which of its SettingsGroups to land on).
 * A pure customer with no shop yet gets a single "Set up your shop" item instead of the three
 * business-scoped ones, since AgentProfileSurface requires an active business to render at all.
 *
 * Built on StackedModule rather than a bespoke slide-in panel so it gets the same tested focus
 * trap, Escape-to-close, and inert-background handling every other panel in the app already has;
 * .menu-drawer-module repositions it from the shared bottom-sheet layout to a left-edge drawer.
 *
 * A signed-out visitor gets Log in / Sign up at the top. The customer home's header deliberately
 * has no auth buttons (unified-chat spec) and its welcome has no auth action, so these are the
 * only always-available sign-in entry there (the recognized-device pill shows only for a device
 * that remembers a past login).
 *
 * "Go to my shop" is a business owner's only in-app way back into seller/workspace mode now that
 * the customer-facing header has no Buy/Sell toggle (selling is reachable only through the header
 * shop icon before a shop exists, or here once one does).
 */
export function MenuDrawer({
  open,
  hasBusiness,
  signedOut,
  onClose,
  onBrowse,
  onMessageHistory,
  onGoToShop,
  onShopSettings,
  onAgentSettings,
  onAccountSettings,
  onSetUpShop,
  onLogIn,
  onSignUp
}: MenuDrawerProps) {
  return (
    <StackedModule
      moduleId="main-menu"
      className="menu-drawer-module"
      open={open}
      title="Menu"
      onClose={onClose}
    >
      {signedOut ? (
        <>
          <button className="menu-item" type="button" onClick={onLogIn}>
            <span className="menu-item-icon">
              <span className="menu-icon-account" aria-hidden="true" />
            </span>
            Log in
          </button>
          <button className="menu-item" type="button" onClick={onSignUp}>
            <span className="menu-item-icon">
              <span className="menu-icon-signup" aria-hidden="true" />
            </span>
            Sign up
          </button>
          <div className="menu-divider" />
        </>
      ) : null}
      <button className="menu-item" type="button" onClick={onMessageHistory}>
        <span className="menu-item-icon">
          <span className="menu-icon-history" aria-hidden="true" />
        </span>
        Message history
      </button>
      <button className="menu-item" type="button" onClick={onBrowse}>
        <span className="menu-item-icon" aria-hidden="true">
          <span className="shop-entry-icon" />
        </span>
        Browse marketplace
      </button>
      <div className="menu-divider" />
      {hasBusiness ? (
        <>
          <button className="menu-item" type="button" onClick={onGoToShop}>
            <span className="menu-item-icon">
              <span className="shop-entry-icon" aria-hidden="true" />
            </span>
            Go to my shop
          </button>
          <button className="menu-item" type="button" onClick={onShopSettings}>
            <span className="menu-item-icon">
              <span className="shop-entry-icon" aria-hidden="true" />
            </span>
            Shop settings
          </button>
          <button className="menu-item" type="button" onClick={onAgentSettings}>
            <span className="menu-item-icon">
              <span className="menu-icon-agent" aria-hidden="true" />
            </span>
            Agent settings
          </button>
          <div className="menu-divider" />
          <button className="menu-item" type="button" onClick={onAccountSettings}>
            <span className="menu-item-icon">
              <span className="menu-icon-account" aria-hidden="true" />
            </span>
            Account settings
          </button>
        </>
      ) : (
        <button className="menu-item" type="button" onClick={onSetUpShop}>
          <span className="menu-item-icon">
            <span className="shop-entry-icon" aria-hidden="true" />
          </span>
          Set up your shop
        </button>
      )}
      <div className="menu-divider" />
      <AppearanceChoice />
      {/* Play forbids a store app updating outside Play, so the installed app never links the APK. */}
      {androidRelease.available && !isNativeDeviceHost() ? (
        <div className="menu-download-footer">
          <a
            className="menu-download-button"
            href={androidRelease.release.downloadUrl}
            aria-label="Download Grogoni for Android"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" />
            </svg>
            Download app
          </a>
        </div>
      ) : null}
    </StackedModule>
  );
}
