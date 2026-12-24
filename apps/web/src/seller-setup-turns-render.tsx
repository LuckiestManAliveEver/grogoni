import type { ConversationMessageContent } from "@grogoni/shared-types";
import { FirstProductOnboarding } from "./FirstProductOnboarding";
import { FirstProductSuccess } from "./FirstProductSuccess";
import "./seller-setup-turns.css";

export interface SetupTurnsRenderProps {
  content: ConversationMessageContent;
  storefrontUrl: string;
  onAddProduct: () => void;
  onPreviewStorefront: () => void;
  onInviteStaff: () => void;
  onOpenSettings: () => void;
  onBrowseCatalogues: () => void;
}

/**
 * Render setup turns (onboarding messages) in the conversation.
 * These appear as agent messages in the home conversation with interactive components.
 */
export function renderSetupTurn(props: SetupTurnsRenderProps) {
  const { content } = props;

  if (content.type === "seller-setup-wizard") {
    return (
      <div className="seller-turn-wrapper setup-wizard-turn">
        <div className="turn-content">
          <h3>Welcome! Let's set up your shop.</h3>
          <div className="wizard-quick-actions">
            <button
              className="action-button primary"
              onClick={props.onAddProduct}
            >
              📸 Add first product
            </button>
            <button
              className="action-button"
              onClick={props.onInviteStaff}
            >
              👥 Invite staff
            </button>
            <button
              className="action-button"
              onClick={props.onOpenSettings}
            >
              ⚙️ Shop settings
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (content.type === "seller-first-product") {
    return (
      <div className="seller-turn-wrapper first-product-turn">
        <FirstProductOnboarding
          onAddProduct={props.onAddProduct}
          onBrowseCatalogues={props.onBrowseCatalogues}
        />
      </div>
    );
  }

  if (content.type === "seller-first-product-success") {
    return (
      <div className="seller-turn-wrapper first-product-success-turn">
        <FirstProductSuccess
          productName="Your product"
          storefrontUrl={props.storefrontUrl}
          onPreviewStorefront={props.onPreviewStorefront}
          onDismiss={() => {}}
        />
      </div>
    );
  }

  return null;
}
