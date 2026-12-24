import { useState } from "react";

export interface FirstProductOnboardingProps {
  onAddProduct: () => void;
  onBrowseCatalogues: () => void;
}

type OnboardingStep = "welcome" | "guidance";

export function FirstProductOnboarding({
  onAddProduct,
  onBrowseCatalogues
}: FirstProductOnboardingProps) {
  const [step, setStep] = useState<OnboardingStep>("welcome");

  return (
    <div className="first-product-onboarding">
      {step === "welcome" ? (
        <>
          <div className="onboarding-header">
            <div className="onboarding-icon">📸</div>
            <h3>Add your first product</h3>
            <p>Get started in 2 minutes. Your product will appear on your storefront instantly.</p>
          </div>

          <div className="onboarding-paths">
            <button
              type="button"
              className="onboarding-path-card primary"
              onClick={onAddProduct}
            >
              <div className="path-icon">📷</div>
              <div className="path-text">
                <h4>Take a photo</h4>
                <p>Quick way to add products</p>
              </div>
              <span className="path-arrow">→</span>
            </button>

            <button
              type="button"
              className="onboarding-path-card"
              onClick={() => setStep("guidance")}
            >
              <div className="path-icon">✏️</div>
              <div className="path-text">
                <h4>Add manually</h4>
                <p>Name, price, and quantity</p>
              </div>
              <span className="path-arrow">→</span>
            </button>

            <button
              type="button"
              className="onboarding-path-card"
              onClick={onBrowseCatalogues}
            >
              <div className="path-icon">📋</div>
              <div className="path-text">
                <h4>Browse templates</h4>
                <p>Copy products from other shops</p>
              </div>
              <span className="path-arrow">→</span>
            </button>
          </div>

          <div className="onboarding-tips">
            <div className="tip">
              <strong>💡 Quick tip:</strong> Product names should be specific. "Coffee" is good, "stuff" is not.
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="onboarding-header">
            <h3>Add product manually</h3>
            <p>Fill in these details to get started</p>
          </div>

          <div className="onboarding-guidance">
            <div className="guidance-section">
              <h4>📌 Product name</h4>
              <p>Be specific. Examples: "Arabica Coffee 1kg", "Tomato 2kg", "Cooking Oil 1L"</p>
              <div className="guidance-example">
                ✓ "Espresso Beans (1kg)" – customers know exactly what they're buying<br/>
                ✗ "Beans" – too vague
              </div>
            </div>

            <div className="guidance-section">
              <h4>💰 Pricing</h4>
              <p>Set your selling price. This is what customers pay.</p>
              <div className="guidance-example">
                Set what your customers will pay. Leave blank if you want to negotiate per customer.
              </div>
            </div>

            <div className="guidance-section">
              <h4>📦 Quantity & unit</h4>
              <p>How much you have and what it's measured in.</p>
              <div className="guidance-example">
                Examples: "50 pieces", "100 kg", "24 boxes"
              </div>
            </div>

            <button
              type="button"
              className="onboarding-btn primary"
              onClick={onAddProduct}
            >
              Continue to form
            </button>
            <button
              type="button"
              className="onboarding-btn secondary"
              onClick={() => setStep("welcome")}
            >
              Back
            </button>
          </div>
        </>
      )}
    </div>
  );
}
