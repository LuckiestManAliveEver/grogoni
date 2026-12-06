import { commerceAddressFromGrogoniId } from "@grogoni/shared-types";

export interface StorefrontPreviewCardProps {
  businessName: string;
  grogoniId: string;
  onBack: () => void;
  /** Starts a message to the shop; `question` is empty when the customer just opens the composer. */
  onMessage: (question: string) => void;
  onTryAsCustomer: () => void;
}

export const storefrontQuickQuestions: ReadonlyArray<{ label: string; question: string }> = [
  { label: "What's in stock?", question: "what do you have in stock?" },
  { label: "Prices", question: "what are your prices?" },
  { label: "Delivery", question: "do you deliver today?" }
];

export function StorefrontPreviewCard({
  businessName,
  grogoniId,
  onBack,
  onMessage,
  onTryAsCustomer
}: StorefrontPreviewCardProps) {
  return (
    <section
      className="generated-card-message storefront-preview-card"
      aria-label={`${businessName} storefront`}
    >
      <button className="storefront-preview-back" type="button" onClick={onBack} aria-label="Back">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </button>
      <header className="storefront-preview-heading">
        <h2>{businessName}</h2>
        <p>{commerceAddressFromGrogoniId(grogoniId)} · what customers see</p>
      </header>
      <div className="storefront-preview-frame">
        <p className="storefront-preview-welcome">Karibu! Ask about stock, prices or delivery.</p>
        <div className="storefront-preview-chips">
          {storefrontQuickQuestions.map(({ label, question }) => (
            <button key={label} type="button" onClick={() => onMessage(question)}>
              {label}
            </button>
          ))}
        </div>
        <button className="storefront-preview-composer" type="button" onClick={() => onMessage("")}>
          Message {businessName}…
        </button>
      </div>
      <button className="storefront-preview-try" type="button" onClick={onTryAsCustomer}>
        Try it as a customer
      </button>
    </section>
  );
}
