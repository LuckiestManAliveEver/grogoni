import { useState } from "react";

export interface FirstProductSuccessProps {
  productName: string;
  storefrontUrl: string;
  onPreviewStorefront: () => void;
  onDismiss: () => void;
}

export function FirstProductSuccess({
  productName,
  storefrontUrl,
  onPreviewStorefront,
  onDismiss
}: FirstProductSuccessProps) {
  const [copied, setCopied] = useState(false);

  function copyLink() {
    navigator.clipboard.writeText(storefrontUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="first-product-success-modal">
      <button
        type="button"
        className="success-close"
        onClick={onDismiss}
        aria-label="Close"
      >
        ✕
      </button>

      <div className="success-content">
        <div className="success-icon">🎉</div>
        <h2>First product added!</h2>
        <p>
          Your <strong>{productName}</strong> is now on your storefront.
        </p>

        <div className="success-next-steps">
          <div className="next-step">
            <div className="step-icon">👁️</div>
            <div className="step-text">
              <h4>Preview your storefront</h4>
              <p>See how customers will find your product</p>
            </div>
            <button
              type="button"
              className="step-cta primary"
              onClick={onPreviewStorefront}
            >
              Preview
            </button>
          </div>

          <div className="next-step">
            <div className="step-icon">🔗</div>
            <div className="step-text">
              <h4>Share your link</h4>
              <p>Start getting orders from customers</p>
            </div>
            <div className="share-link-box">
              <code>{storefrontUrl}</code>
              <button
                type="button"
                className="copy-btn"
                onClick={copyLink}
                title="Copy to clipboard"
              >
                {copied ? "✓ Copied" : "Copy"}
              </button>
            </div>
          </div>
        </div>

        <div className="success-tips">
          <strong>💡 Next:</strong> Add more products to build your storefront. Each product goes live instantly.
        </div>
      </div>

      <div className="success-actions">
        <button type="button" className="success-btn" onClick={onDismiss}>
          Continue adding products
        </button>
      </div>
    </div>
  );
}
